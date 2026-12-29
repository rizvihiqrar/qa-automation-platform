import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkDockerfile, format, ignoreCovers, parseDockerfile, RULES } from '../src/lint.ts';

const GOOD = [
  'FROM node:24-alpine',
  'WORKDIR /srv',
  'COPY app/server.mjs ./server.mjs',
  'USER node',
  'EXPOSE 8080',
  'HEALTHCHECK CMD node -e "process.exit(0)"',
  'CMD ["node", "server.mjs"]',
  '',
].join('\n');
const IGNORE = '.git\nnode_modules\n.env\n';

const verdict = (dockerfile: string, ignore: string | null = IGNORE): Record<string, boolean> => Object.fromEntries(checkDockerfile(dockerfile, ignore).map((f) => [f.id, f.pass]));
const failing = (dockerfile: string, ignore: string | null = IGNORE): string[] => Object.entries(verdict(dockerfile, ignore)).filter(([, p]) => !p).map(([id]) => id);
const without = (re: RegExp): string => GOOD.split('\n').filter((l) => !re.test(l)).join('\n');

describe('parseDockerfile', () => {
  test('joins continued lines, drops comments and blanks, and keeps the first line number', () => {
    const got = parseDockerfile('# top\n\nRUN a \\\n  # note\n  && b \\\n  && c\nCMD ["x"]\n');
    assert.deepEqual(got.map((i) => [i.name, i.args, i.line]), [['RUN', 'a && b && c', 3], ['CMD', '["x"]', 7]]);
  });
  test('numbers the build stages from 0', () => {
    const got = parseDockerfile('FROM a:1 AS build\nRUN x\nFROM b:1\nCOPY --from=build /x /x\n');
    assert.deepEqual(got.map((i) => i.stage), [0, 0, 1, 1]);
  });
  test('reads instruction names in any case and tolerates CRLF', () => {
    const got = parseDockerfile('from a:1\r\nuser node\r\n');
    assert.deepEqual(got.map((i) => [i.name, i.args]), [['FROM', 'a:1'], ['USER', 'node']]);
  });
  test('an empty file has no instructions', () => assert.deepEqual(parseDockerfile(''), []));
  test('a blank line inside a continued instruction does not end it', () => {
    assert.deepEqual(parseDockerfile('RUN a \\\n\n  && b\nCMD ["x"]\n').map((i) => [i.name, i.args]), [['RUN', 'a && b'], ['CMD', '["x"]']]);
  });
  test('an ARG before the first FROM belongs to no stage, so it is not judged as part of the image', () => {
    const got = parseDockerfile('ARG V=1\nFROM node:24\n');
    assert.deepEqual(got.map((i) => i.stage), [-1, 0]);
    assert.ok(!failing('ARG API_TOKEN=x\n' + GOOD).includes('DK-3') );
  });
});

describe('the good Dockerfile', () => {
  test('passes all nine rules and the list of rules has nine entries', () => {
    assert.equal(RULES.length, 9);
    assert.deepEqual(failing(GOOD), []);
  });
  test('format prints one line per rule and a total', () => {
    const lines = format(checkDockerfile(GOOD, IGNORE)).split('\n');
    assert.equal(lines.length, 10);
    assert.equal(lines.at(-1), '9 of 9 passed');
    assert.ok(lines.slice(0, 9).every((l) => l.startsWith('PASS DK-')));
  });
  test('format counts a failure', () => {
    const text = format(checkDockerfile(without(/^USER/), IGNORE));
    assert.match(text, /^FAIL DK-2 /m);
    assert.ok(text.endsWith('8 of 9 passed'));
  });
});

describe('DK-1 pinned base images', () => {
  test('a tag passes; no tag, latest, and an empty tag fail', () => {
    assert.deepEqual(failing(GOOD.replace('node:24-alpine', 'node:24-alpine')), []);
    for (const image of ['node', 'node:latest', 'NODE:LATEST', 'node:']) assert.ok(failing(GOOD.replace('node:24-alpine', image)).includes('DK-1'), image);
  });
  test('a digest passes without a tag', () => assert.ok(!failing(GOOD.replace('node:24-alpine', 'node@sha256:' + 'a'.repeat(64))).includes('DK-1')));
  test('a registry with a port is not mistaken for a tag', () => {
    assert.ok(failing(GOOD.replace('node:24-alpine', 'localhost:5000/node')).includes('DK-1'));
    assert.ok(!failing(GOOD.replace('node:24-alpine', 'localhost:5000/node:24')).includes('DK-1'));
  });
  test('scratch and an earlier stage name are fine; a build argument cannot be checked', () => {
    assert.ok(!failing('FROM node:24 AS build\nFROM build\n' + GOOD.split('\n').slice(1).join('\n')).includes('DK-1'));
    assert.ok(!failing('FROM scratch\n' + GOOD.split('\n').slice(1).join('\n')).includes('DK-1'));
    assert.ok(failing(GOOD.replace('node:24-alpine', '${BASE}')).includes('DK-1'));
  });
  test('every stage is checked, and --platform is ignored', () => {
    assert.ok(failing('FROM node AS build\n' + GOOD).includes('DK-1'));
    assert.ok(!failing(GOOD.replace('FROM ', 'FROM --platform=linux/amd64 ')).includes('DK-1'));
  });
  test('no FROM at all fails', () => assert.ok(failing(without(/^FROM/)).includes('DK-1')));
});

describe('DK-2 non-root user', () => {
  test('a USER line passes; none, root, 0 and root:root fail', () => {
    assert.ok(!failing(GOOD).includes('DK-2'));
    assert.ok(failing(without(/^USER/)).includes('DK-2'));
    for (const u of ['root', '0', 'ROOT', 'root:root', '0:0']) assert.ok(failing(GOOD.replace('USER node', `USER ${u}`)).includes('DK-2'), u);
  });
  test('a numeric id and user:group pass', () => {
    for (const u of ['1000', 'node:node', '1000:1000']) assert.ok(!failing(GOOD.replace('USER node', `USER ${u}`)).includes('DK-2'), u);
  });
  test('only the last USER counts', () => {
    assert.ok(failing(GOOD.replace('USER node', 'USER node\nUSER root')).includes('DK-2'));
    assert.ok(!failing(GOOD.replace('USER node', 'USER root\nUSER node')).includes('DK-2'));
  });
  test('a USER in an earlier stage does not count for the final image', () => {
    const multi = 'FROM node:24 AS build\nUSER node\nFROM node:24-alpine\nHEALTHCHECK CMD true\nEXPOSE 80\nCMD ["x"]\n';
    assert.ok(failing(multi).includes('DK-2'));
  });
});

describe('DK-3 health check', () => {
  test('present passes; missing, NONE and no CMD fail', () => {
    assert.ok(!failing(GOOD).includes('DK-3'));
    assert.ok(failing(without(/^HEALTHCHECK/)).includes('DK-3'));
    assert.ok(failing(GOOD.replace(/HEALTHCHECK CMD.*/, 'HEALTHCHECK NONE')).includes('DK-3'));
    assert.ok(failing(GOOD.replace(/HEALTHCHECK CMD.*/, 'HEALTHCHECK --interval=5s')).includes('DK-3'));
  });
  test('options before CMD and a continued line are read', () => {
    assert.ok(!failing(GOOD.replace(/HEALTHCHECK CMD.*/, 'HEALTHCHECK --interval=5s \\\n  CMD true')).includes('DK-3'));
  });
  test('a health check in an earlier stage does not count', () => {
    const multi = 'FROM node:24 AS build\nHEALTHCHECK CMD true\nFROM node:24-alpine\nUSER node\nEXPOSE 80\nCMD ["x"]\n';
    assert.ok(failing(multi).includes('DK-3'));
  });
});

describe('DK-4 secrets', () => {
  test('a secret-looking name with a value fails, in ENV and ARG, in both forms', () => {
    for (const line of ['ENV API_TOKEN=abc', 'ENV DB_PASSWORD hunter2', 'ARG NPM_TOKEN=abc', 'ENV a=1 SECRET_KEY="x y"', 'ENV aws_access_key=AKIA', 'ENV PRIVATE_KEY=-----']) {
      assert.ok(failing(GOOD.replace('WORKDIR /srv', line)).includes('DK-4'), line);
    }
  });
  test('the same name with no value passes, and so does a name that only contains a word like TOKEN in a longer word', () => {
    for (const line of ['ARG NPM_TOKEN', 'ENV API_TOKEN=', 'ENV PORT=8080 NODE_ENV=production']) assert.ok(!failing(GOOD.replace('WORKDIR /srv', line)).includes('DK-4'), line);
  });
  test('a reference to a build argument still fails, because ENV stores the value in the image', () => {
    for (const line of ['ENV API_TOKEN=$BUILD_TOKEN', 'ENV API_TOKEN=${BUILD_TOKEN}']) assert.ok(failing(GOOD.replace('WORKDIR /srv', line)).includes('DK-4'), line);
  });
});

describe('DK-5 .dockerignore', () => {
  test('all three entries pass; a missing file fails', () => {
    assert.ok(!failing(GOOD).includes('DK-5'));
    assert.ok(failing(GOOD, null).includes('DK-5'));
  });
  test('each entry is needed', () => {
    for (const drop of ['.git', 'node_modules', '.env']) assert.ok(failing(GOOD, IGNORE.replace(drop + '\n', '')).includes('DK-5'), drop);
  });
  test('slashes, **/ and .env* are accepted', () => {
    assert.ok(ignoreCovers('/.git/\n**/node_modules\n.env*\n', '.git'));
    assert.ok(ignoreCovers('**/node_modules/\n', 'node_modules'));
    assert.ok(ignoreCovers('.env*\n', '.env'));
    assert.ok(ignoreCovers('*.env\n', '.env'));
  });
  test('a comment does not count and a later ! line takes an entry back', () => {
    assert.equal(ignoreCovers('# .git\n', '.git'), false);
    assert.equal(ignoreCovers('.env\n!.env\n', '.env'), false);
    assert.equal(ignoreCovers('!.env\n.env\n', '.env'), true);
  });
  test('CRLF files are read', () => assert.ok(!failing(GOOD, '.git\r\nnode_modules\r\n.env\r\n').includes('DK-5')));
});

describe('DK-6 COPY not ADD', () => {
  test('ADD fails; COPY passes; the word ADD inside a RUN is not an instruction', () => {
    assert.ok(failing(GOOD.replace('COPY app', 'ADD app')).includes('DK-6'));
    assert.ok(!failing(GOOD.replace('WORKDIR /srv', 'RUN echo ADD')).includes('DK-6'));
  });
});

describe('DK-7 download piped into a shell', () => {
  test('curl or wget piped into sh, bash or zsh fails', () => {
    for (const cmd of ['curl -sSL https://x.invalid/a | sh', 'wget -qO- https://x.invalid/a | bash', 'curl https://x.invalid | sudo sh', 'curl -s x | zsh', 'sh -c "$(curl -fsSL https://x.invalid/a)"', 'bash <(curl -s https://x.invalid/a)', "bash -c '$(wget -qO- https://x.invalid/a)'"]) {
      assert.ok(failing(GOOD.replace('WORKDIR /srv', `RUN ${cmd}`)).includes('DK-7'), cmd);
    }
  });
  test('a download saved to a file, or piped to tar, passes', () => {
    for (const cmd of ['curl -o a.tgz https://x.invalid/a && tar xzf a.tgz', 'curl -s https://x.invalid | tar xz', 'wget -O a https://x.invalid']) {
      assert.ok(!failing(GOOD.replace('WORKDIR /srv', `RUN ${cmd}`)).includes('DK-7'), cmd);
    }
  });
});

describe('DK-8 exec form start command', () => {
  test('JSON form passes; shell form, ENTRYPOINT shell form and none fail', () => {
    assert.ok(!failing(GOOD).includes('DK-8'));
    assert.ok(failing(GOOD.replace('CMD ["node", "server.mjs"]', 'CMD node server.mjs')).includes('DK-8'));
    assert.ok(failing(GOOD.replace('CMD ["node", "server.mjs"]', 'ENTRYPOINT node server.mjs')).includes('DK-8'));
    assert.ok(failing(without(/^CMD/)).includes('DK-8'));
  });
  test('ENTRYPOINT in exec form with a CMD in exec form passes', () => {
    assert.ok(!failing(GOOD.replace('CMD ["node", "server.mjs"]', 'ENTRYPOINT ["node"]\nCMD ["server.mjs"]')).includes('DK-8'));
  });
});

describe('DK-9 EXPOSE', () => {
  test('a port passes; none, or a name instead of a number, fails', () => {
    assert.ok(!failing(GOOD).includes('DK-9'));
    assert.ok(failing(without(/^EXPOSE/)).includes('DK-9'));
    assert.ok(failing(GOOD.replace('EXPOSE 8080', 'EXPOSE web')).includes('DK-9'));
  });
  test('a protocol suffix and several ports are fine', () => {
    assert.ok(!failing(GOOD.replace('EXPOSE 8080', 'EXPOSE 8080/tcp 9090')).includes('DK-9'));
  });
});

describe('rules do not hide each other', () => {
  test('breaking one rule fails only that rule', () => {
    const breaks: Array<[string, string]> = [
      ['DK-1', GOOD.replace('node:24-alpine', 'node:latest')],
      ['DK-2', without(/^USER/)],
      ['DK-3', without(/^HEALTHCHECK/)],
      ['DK-4', GOOD.replace('WORKDIR /srv', 'ENV API_TOKEN=abc')],
      ['DK-6', GOOD.replace('COPY app', 'ADD app')],
      ['DK-7', GOOD.replace('WORKDIR /srv', 'RUN curl x | sh')],
      ['DK-8', GOOD.replace('CMD ["node", "server.mjs"]', 'CMD node server.mjs')],
      ['DK-9', without(/^EXPOSE/)],
    ];
    for (const [id, text] of breaks) assert.deepEqual(failing(text), [id], id);
    assert.deepEqual(failing(GOOD, 'node_modules\n'), ['DK-5']);
  });
});
