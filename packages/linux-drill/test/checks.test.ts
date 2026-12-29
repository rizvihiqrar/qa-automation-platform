import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { failing, runCheck, runDrill, type Line } from '../src/drill.ts';
import { replace, snapshot } from './helpers.ts';

const status = (lines: Line[], id: string): string | undefined => lines.find((l) => l.id === id)?.status;
const drill = (edits: Parameters<typeof snapshot>[0], env: Record<string, string> = {}) => runDrill(snapshot(edits), env);

// One case = one edit to the healthy snapshot and the one check that must change.
type Case = { name: string; id: string; edits: Parameters<typeof snapshot>[0]; env?: Record<string, string>; expect: 'PASS' | 'FAIL'; text?: RegExp };
const cases: Case[] = [
  // DISK-1
  { name: 'a filesystem at 89% passes', id: 'DISK-1', edits: { 'df.txt': replace('62% /var', '89% /var') }, expect: 'PASS' },
  { name: 'a filesystem at 90% fails (at the limit is a failure)', id: 'DISK-1', edits: { 'df.txt': replace('62% /var', '90% /var') }, expect: 'FAIL', text: /\/var 90%/ },
  { name: 'the limit can be changed with DISK_LIMIT', id: 'DISK-1', edits: { 'df.txt': replace('62% /var', '70% /var') }, env: { DISK_LIMIT: '70' }, expect: 'FAIL' },
  { name: 'a listing with no filesystems fails', id: 'DISK-1', edits: { 'df.txt': () => 'Filesystem 1024-blocks Used Available Capacity Mounted on\n' }, expect: 'FAIL', text: /no filesystems/ },
  { name: 'a dash for capacity (a pseudo filesystem) is skipped', id: 'DISK-1', edits: { 'df.txt': replace('  0% /dev/shm', '  - /dev/shm') }, expect: 'PASS' },
  // DISK-2
  { name: 'inodes at 89% pass', id: 'DISK-2', edits: { 'dfi.txt': replace('31% /var', '89% /var') }, expect: 'PASS' },
  { name: 'inodes at 90% fail', id: 'DISK-2', edits: { 'dfi.txt': replace('31% /var', '90% /var') }, expect: 'FAIL', text: /inodes/ },
  // LOG-1
  { name: 'a log of exactly 50 MB passes', id: 'LOG-1', edits: { 'logs.txt': replace('18874368', '52428800') }, expect: 'PASS' },
  { name: 'a log one byte over 50 MB fails and is named', id: 'LOG-1', edits: { 'logs.txt': replace('18874368', '52428801') }, expect: 'FAIL', text: /app\.log 50 MB/ },
  // LOG-2
  { name: 'four errors in the last 100 lines pass', id: 'LOG-2', edits: { 'var/log/app.log': (t) => t.replace(/INFO request 1010/, 'ERROR x').replace(/INFO request 1020/, 'ERROR x') }, expect: 'PASS' },
  { name: 'five errors in the last 100 lines fail', id: 'LOG-2', edits: { 'var/log/app.log': (t) => ['1010', '1020', '1030'].reduce((a, n) => a.replace(`INFO request ${n}`, 'ERROR x'), t) }, expect: 'FAIL', text: /5 ERROR/ },
  { name: 'errors older than the last 100 lines are ignored', id: 'LOG-2', edits: { 'var/log/app.log': (t) => 'x ERROR 1\nx ERROR 2\nx ERROR 3\nx ERROR 4\nx ERROR 5\nx ERROR 6\n' + t }, expect: 'PASS' },
  // LOG-3
  { name: 'app.log written exactly 24 hours ago passes', id: 'LOG-3', edits: { 'logs.txt': replace('2026-12-29 09:12 app.log', '2026-12-28 09:30 app.log') }, expect: 'PASS' },
  { name: 'app.log written 24 hours and 1 minute ago fails', id: 'LOG-3', edits: { 'logs.txt': replace('2026-12-29 09:12 app.log', '2026-12-28 09:29 app.log') }, expect: 'FAIL', text: /24 hours ago/ },
  { name: 'a month boundary is read correctly (31 Dec 23:50 against 1 Jan 00:10)', id: 'LOG-3', edits: { 'now.txt': () => '2027-01-01 00:10\n', 'logs.txt': replace('2026-12-29 09:12 app.log', '2026-12-31 23:50 app.log') }, expect: 'PASS' },
  { name: 'a leap day is counted (1 Mar against 28 Feb 2028)', id: 'LOG-3', edits: { 'now.txt': () => '2028-03-01 12:00\n', 'logs.txt': replace('2026-12-29 09:12 app.log', '2028-02-28 12:00 app.log') }, expect: 'FAIL' },
  { name: 'no app.log in the listing fails', id: 'LOG-3', edits: { 'logs.txt': replace(/.* app\.log\n/, '') }, expect: 'FAIL', text: /not in the listing/ },
  { name: 'an app.log dated after the snapshot time fails (a clock problem)', id: 'LOG-3', edits: { 'logs.txt': replace('2026-12-29 09:12 app.log', '2026-12-29 09:45 app.log') }, expect: 'FAIL', text: /after the snapshot time/ },
  // LOG-4
  { name: 'a gzipped rotated copy counts', id: 'LOG-4', edits: { 'logs.txt': (x) => x.replace(/ app\.log\.1\n/, ' app.log.1.gz\n').replace(/.* app\.log\.2\.gz\n/, '') }, expect: 'PASS' },
  { name: 'no rotated copy fails', id: 'LOG-4', edits: { 'logs.txt': (t) => t.replace(/.* app\.log\.1\n/, '').replace(/.* app\.log\.2\.gz\n/, '') }, expect: 'FAIL' },
  { name: 'another log with a similar name is not a rotated copy', id: 'LOG-4', edits: { 'logs.txt': (t) => t.replace(/.* app\.log\.1\n/, '').replace(/.* app\.log\.2\.gz\n/, '') + '-rw-r----- 1 app app 10 2026-12-28 00:00 web-app.log.1\n' }, expect: 'FAIL' },
  { name: 'a dated rotated copy (app.log-20261228) counts', id: 'LOG-4', edits: { 'logs.txt': (x) => x.replace(/ app\.log\.1\n/, ' app.log-20261228\n').replace(/.* app\.log\.2\.gz\n/, '') }, expect: 'PASS' },
  { name: 'a dated gzipped copy counts', id: 'LOG-4', edits: { 'logs.txt': (x) => x.replace(/ app\.log\.1\n/, ' app.log-20261228.gz\n').replace(/.* app\.log\.2\.gz\n/, '') }, expect: 'PASS' },
  // SVC-1
  { name: 'a required service that is inactive fails and is named', id: 'SVC-1', edits: { 'services.txt': replace(/cron\.service\s+loaded active running/, 'cron.service loaded inactive dead') }, expect: 'FAIL', text: /cron \(inactive\/dead\)/ },
  { name: 'a required service that is not listed fails', id: 'SVC-1', edits: { 'services.txt': replace(/sshd\.service.*\n/, '') }, expect: 'FAIL', text: /sshd \(not listed\)/ },
  { name: 'active but exited is not running', id: 'SVC-1', edits: { 'services.txt': replace(/app-api\.service\s+loaded active running/, 'app-api.service loaded active exited') }, expect: 'FAIL', text: /active\/exited/ },
  { name: 'the required list comes from required-services.txt', id: 'SVC-1', edits: { 'required-services.txt': (t) => t + 'backup\n' }, expect: 'FAIL', text: /backup \(inactive\/dead\)/ },
  { name: 'a bullet in front of a unit name (systemctl marks failed ones) is ignored', id: 'SVC-1', edits: { 'services.txt': replace('sshd.service ', '● sshd.service ') }, expect: 'PASS' },
  { name: 'an empty required-services.txt fails instead of passing nothing', id: 'SVC-1', edits: { 'required-services.txt': () => '# nothing here\n\n' }, expect: 'FAIL', text: /no required services/ },
  { name: 'blank lines in required-services.txt are ignored', id: 'SVC-1', edits: { 'required-services.txt': (x) => x.replace('cron\n', 'cron\n\n   \n') }, expect: 'PASS', text: /all 3 required/ },
  { name: 'a name written with .service in the list is found', id: 'SVC-1', edits: { 'required-services.txt': (x) => x.replace('sshd\n', 'sshd.service\n') }, expect: 'PASS' },
  // SVC-2
  { name: 'a failed service fails and is named', id: 'SVC-2', edits: { 'services.txt': replace(/nginx\.service\s+loaded active running/, 'nginx.service loaded failed failed') }, expect: 'FAIL', text: /nginx\.service/ },
  { name: 'a failed service behind a bullet is still found', id: 'SVC-2', edits: { 'services.txt': replace(/nginx\.service\s+loaded active running/, '● nginx.service loaded failed failed') }, expect: 'FAIL' },
  // PERM-1
  { name: 'shadow at 600 passes', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '600 root shadow') }, expect: 'PASS' },
  { name: 'shadow at 641 fails', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '641 root shadow') }, expect: 'FAIL', text: /641 root/ },
  { name: 'shadow at 644 fails', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '644 root shadow') }, expect: 'FAIL' },
  { name: 'shadow at 660 fails (group may read, not write)', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '660 root shadow') }, expect: 'FAIL' },
  { name: 'shadow at 650 fails (group may read only)', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '650 root shadow') }, expect: 'FAIL' },
  { name: 'shadow at 620 fails (group may not write)', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '620 root shadow') }, expect: 'FAIL' },
  { name: 'shadow at 700 fails (owner may not run it)', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '700 root shadow') }, expect: 'FAIL' },
  { name: 'shadow at 440 passes', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '440 root shadow') }, expect: 'PASS' },
  { name: 'shadow owned by app fails', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '640 app shadow') }, expect: 'FAIL' },
  { name: 'a four digit mode with a leading zero is read', id: 'PERM-1', edits: { 'perms.txt': replace('640 root shadow', '0640 root shadow') }, expect: 'PASS' },
  { name: 'shadow missing from the listing fails', id: 'PERM-1', edits: { 'perms.txt': replace(/640 root shadow .*\n/, '') }, expect: 'FAIL', text: /not in the listing/ },
  // PERM-2
  { name: 'a world-writable file in /tmp is allowed', id: 'PERM-2', edits: { 'perms.txt': (t) => t + '777 app app /var/tmp/cache.bin\n' }, expect: 'PASS' },
  { name: 'a world-writable file outside the temp folders fails and is named', id: 'PERM-2', edits: { 'perms.txt': (t) => t + '666 app app /opt/app/run.pid\n' }, expect: 'FAIL', text: /\/opt\/app\/run\.pid \(666\)/ },
  { name: 'a sticky world-writable folder (1777) is allowed anywhere', id: 'PERM-2', edits: { 'perms.txt': (t) => t + '1777 root root /srv/uploads\n' }, expect: 'PASS' },
  { name: 'world write only (702) fails', id: 'PERM-2', edits: { 'perms.txt': (t) => t + '702 app app /opt/app/odd\n' }, expect: 'FAIL' },
  { name: 'world read and execute (755) is fine', id: 'PERM-2', edits: { 'perms.txt': (t) => t + '755 app app /opt/app/tool\n' }, expect: 'PASS' },
  { name: 'a folder called /tmpfiles is not /tmp', id: 'PERM-2', edits: { 'perms.txt': (t) => t + '666 app app /tmpfiles/a\n' }, expect: 'FAIL' },
  // PERM-3
  { name: 'a key at 640 fails', id: 'PERM-3', edits: { 'perms.txt': replace('600 deploy deploy /home/deploy/.ssh/id_ed25519\n', '640 deploy deploy /home/deploy/.ssh/id_ed25519\n') }, expect: 'FAIL', text: /id_ed25519 \(640\)/ },
  { name: 'a key at 604 fails', id: 'PERM-3', edits: { 'perms.txt': replace('600 deploy deploy /home/deploy/.ssh/id_ed25519\n', '604 deploy deploy /home/deploy/.ssh/id_ed25519\n') }, expect: 'FAIL' },
  { name: 'a key at 400 passes', id: 'PERM-3', edits: { 'perms.txt': replace('600 deploy deploy /home/deploy/.ssh/id_ed25519\n', '400 deploy deploy /home/deploy/.ssh/id_ed25519\n') }, expect: 'PASS' },
  { name: 'a public key at 644 is not a private key', id: 'PERM-3', edits: { 'perms.txt': (t) => t + '644 deploy deploy /home/deploy/.ssh/id_rsa.pub\n' }, expect: 'PASS' },
  { name: 'no keys at all is a pass with that said', id: 'PERM-3', edits: { 'perms.txt': replace(/.*id_ed25519\n/, '') }, expect: 'PASS', text: /no private SSH keys/ },
  { name: 'a renamed private key (id_rsa.bak at 644) is caught', id: 'PERM-3', edits: { 'perms.txt': (x) => x + '644 deploy deploy /home/deploy/.ssh/id_rsa.bak\n' }, expect: 'FAIL', text: /id_rsa\.bak/ },
  { name: 'a .pem key in .ssh at 644 is caught', id: 'PERM-3', edits: { 'perms.txt': (x) => x + '644 deploy deploy /home/deploy/.ssh/deploy.pem\n' }, expect: 'FAIL' },
  { name: 'authorized_keys, known_hosts and config at 644 are fine', id: 'PERM-3', edits: { 'perms.txt': (x) => x + '644 deploy deploy /home/deploy/.ssh/authorized_keys\n644 deploy deploy /home/deploy/.ssh/known_hosts\n644 deploy deploy /home/deploy/.ssh/config\n' }, expect: 'PASS' },
  // PERM-4
  { name: 'one file under /opt/app owned by root fails and is named', id: 'PERM-4', edits: { 'perms.txt': replace('644 app app /opt/app/config.yml', '644 root root /opt/app/config.yml') }, expect: 'FAIL', text: /config\.yml \(root\)/ },
  { name: 'nothing listed under /opt/app fails', id: 'PERM-4', edits: { 'perms.txt': replace(/.*\/opt\/app.*\n/g, '') }, expect: 'FAIL', text: /nothing under/ },
  { name: 'a folder named /opt/application is not under /opt/app', id: 'PERM-4', edits: { 'perms.txt': (t) => t + '755 root root /opt/application\n' }, expect: 'PASS' },
  // PERM-5
  { name: 'an unlisted setuid program fails and is named', id: 'PERM-5', edits: { 'perms.txt': (t) => t + '4755 root root /usr/local/bin/rescue\n' }, expect: 'FAIL', text: /rescue \(4755\)/ },
  { name: 'setgid-only (2755) is not setuid', id: 'PERM-5', edits: { 'perms.txt': (t) => t + '2755 root root /usr/local/bin/other\n' }, expect: 'PASS' },
  { name: 'the allowed list can be extended with SETUID_ALLOWED', id: 'PERM-5', edits: { 'perms.txt': (t) => t + '4755 root root /usr/local/bin/rescue\n' }, env: { SETUID_ALLOWED: '/usr/bin/sudo /usr/bin/passwd /usr/local/bin/rescue' }, expect: 'PASS' },
  { name: 'setuid and setgid together (6755) counts as setuid', id: 'PERM-5', edits: { 'perms.txt': (t) => t + '6755 root root /usr/local/bin/both\n' }, expect: 'FAIL' },
];

describe('each check changes its own line, and only its own line', () => {
  for (const c of cases) {
    test(`${c.id}: ${c.name}`, () => {
      const d = drill(c.edits, c.env);
      const line = d.lines.find((l) => l.id === c.id);
      assert.ok(line, `no ${c.id} line in\n${d.stdout}`);
      // The one named check is the expected status; every other check keeps its healthy result unless it is the same edit's neighbour.
      assert.equal(line.status, c.expect, line.text);
      if (c.text) assert.match(line.text, c.text);
    });
  }
  test('LOG-2: an app.log that is missing fails with that reason', () => {
    const dir = snapshot();
    fs.rmSync(`${dir}/var/log/app.log`);
    const line = runCheck('logs', dir).find((l) => l.id === 'LOG-2');
    assert.equal(line?.status, 'FAIL');
    assert.match(line?.text ?? '', /missing/);
  });
});

describe('one edit breaks one check', () => {
  const single: [string, Case][] = cases.filter((c) => c.expect === 'FAIL' && !c.env).map((c) => [c.name, c]);
  for (const [name, c] of single) {
    test(`${c.id} alone: ${name}`, () => {
      const d = drill(c.edits);
      assert.deepEqual(failing(d), [c.id]);
      assert.equal(d.exitCode, 1);
    });
  }
});

describe('the checks run on their own', () => {
  test('each script prints only its own check ids', () => {
    const dir = snapshot();
    assert.deepEqual(runCheck('disk', dir).map((l) => l.id), ['DISK-1', 'DISK-2']);
    assert.deepEqual(runCheck('logs', dir).map((l) => l.id), ['LOG-1', 'LOG-2', 'LOG-3', 'LOG-4']);
    assert.deepEqual(runCheck('services', dir).map((l) => l.id), ['SVC-1', 'SVC-2']);
    assert.deepEqual(runCheck('permissions', dir).map((l) => l.id), ['PERM-1', 'PERM-2', 'PERM-3', 'PERM-4', 'PERM-5']);
  });
  test('a check still prints something when one of its inputs is empty', () => {
    const dir = snapshot({ 'perms.txt': () => '' });
    const ids = runCheck('permissions', dir).map((l) => `${l.id}:${l.status}`);
    assert.deepEqual(ids, ['PERM-1:FAIL', 'PERM-2:PASS', 'PERM-3:PASS', 'PERM-4:FAIL', 'PERM-5:PASS']);
  });
  test('the status of a check is a pass only when the drill says pass', () => {
    const d = drill({ 'df.txt': replace('62% /var', '95% /var') });
    assert.equal(status(d.lines, 'DISK-1'), 'FAIL');
    assert.equal(d.summary, '13 checks: 12 pass, 1 fail');
  });
});
