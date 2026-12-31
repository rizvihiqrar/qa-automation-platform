import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AccessFileError, checkAccess, parseAccessFile, parseDay, RULES } from '../src/access.ts';
import { byId, changed, check, failedIds, real, TODAY } from './helpers.ts';

describe('reading the file', () => {
  test('bad JSON, a non-object and a missing assignments list are errors that name the file', () => {
    assert.throws(() => parseAccessFile('{', 'a.json'), (e: Error) => e instanceof AccessFileError && /a\.json: not valid JSON/.test(e.message));
    assert.throws(() => parseAccessFile('[]', 'a.json'), /top level must be an object/);
    assert.throws(() => parseAccessFile('{}', 'a.json'), /no assignments list/);
  });
  test('an assignment with no principal name or no role is an error', () => {
    assert.throws(() => parseAccessFile('{"assignments":[{"role":"Reader"}]}'), /assignment 1 needs/);
    assert.throws(() => parseAccessFile('{"assignments":[{"principal":{"name":"g"}}]}'), /assignment 1 needs/);
  });
  test('missing fields get plain defaults: active, no end date, 90-day interval', () => {
    const m = parseAccessFile('{"assignments":[{"principal":{"name":"g","type":"Group"},"role":"Reader"}]}');
    assert.equal(m.assignments[0]!.mode, 'active');
    assert.equal(m.assignments[0]!.expires, null);
    assert.equal(m.reviewIntervalDays, 90);
    assert.equal(m.assignments[0]!.id, '#1');
  });
  test('parseDay accepts real calendar days only', () => {
    assert.equal(parseDay('2026-12-30'), parseDay('2026-12-29')! + 1);
    for (const bad of ['2026-02-30', '2026-13-01', '30/12/2026', '', 7, null, undefined]) assert.equal(parseDay(bad), null, String(bad));
  });
  test('today must be a date', () => {
    assert.throws(() => checkAccess(real(), 'tomorrow'), /today must be a date/);
  });
});

describe('the rule list', () => {
  test('has eight rules AR-1 to AR-8 and every finding carries its rule', () => {
    assert.deepEqual(RULES.map((r) => r.id), ['AR-1', 'AR-2', 'AR-3', 'AR-4', 'AR-5', 'AR-6', 'AR-7', 'AR-8']);
    assert.deepEqual(check(real()).map((f) => f.id), RULES.map((r) => r.id));
  });
  test('the real file passes all eight', () => {
    for (const f of check(real())) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
});

describe('AR-1 no standing Owner', () => {
  test('an active Owner on a group fails and names the assignment', () => {
    const m = changed((r) => { r.assignments[0].mode = 'active'; });
    assert.deepEqual(failedIds(m), ['AR-1', 'AR-7']); // an Owner on the whole subscription also reaches every resource group
    assert.match(byId(check(m), 'AR-1').detail, /ra-001 sg-platform-owners \(Owner\) is a standing Owner/);
  });
  test('User Access Administrator counts as Owner-level', () => {
    const m = changed((r) => { r.assignments[1].role = 'User Access Administrator'; });
    assert.match(byId(check(m), 'AR-1').detail, /ra-002.*standing User Access Administrator/);
  });
  test('an eligible Owner passes, and so does an active Contributor', () => {
    assert.equal(byId(check(real()), 'AR-1').pass, true);
  });
  test('role names are matched without regard to capitals', () => {
    const m = changed((r) => { r.assignments[0].mode = 'Active'; r.assignments[0].role = 'owner'; });
    assert.match(byId(check(m), 'AR-1').detail, /standing owner/);
  });
  test('with no Owner-level assignments the pass message says so', () => {
    const m = changed((r) => { r.assignments = r.assignments.filter((a: any) => a.role !== 'Owner'); r.breakGlassAccounts = r.breakGlassAccounts.slice(0, 0); }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(m), 'AR-1').detail, /no Owner-level assignments/);
  });
  test('a listed break-glass account may hold Owner all the time', () => {
    assert.equal(real().assignments.filter((a) => a.role === 'Owner' && a.mode === 'active').length, 2);
    assert.equal(byId(check(real()), 'AR-1').pass, true);
  });
  test('the break-glass exception follows the list, not the breakGlass flag', () => {
    const m = changed((r) => { r.breakGlassAccounts = r.breakGlassAccounts.slice(1); });
    assert.match(byId(check(m), 'AR-1').detail, /breakglass-1@mock-tenant\.example/);
  });
});

describe('AR-2 groups, not people', () => {
  test('a missing, odd or differently written principal type is not trusted', () => {
    const none = changed((r) => { delete r.assignments[2].principal.type; });
    assert.match(byId(check(none), 'AR-2').detail, /no principal type/);
    const guest = changed((r) => { r.assignments[2].principal.type = 'Guest'; });
    assert.match(byId(check(guest), 'AR-2').detail, /principal of type Guest/);
    const lower = changed((r) => { r.assignments[2].principal.type = 'user'; });
    assert.match(byId(check(lower), 'AR-2').detail, /given to a person/);
    const group = changed((r) => { r.assignments[2].principal.type = 'group'; });
    assert.equal(byId(check(group), 'AR-2').pass, true);
  });
  test('a person holding a role fails', () => {
    const m = changed((r) => { r.assignments[2].principal = { type: 'User', name: 'sam.lee@mock-tenant.example' }; });
    assert.deepEqual(failedIds(m), ['AR-2']);
    assert.match(byId(check(m), 'AR-2').detail, /ra-003 sam\.lee@mock-tenant\.example \(Reader\) is given to a person/);
  });
  test('a service principal is fine', () => {
    assert.equal(real().assignments.some((a) => a.principalType === 'ServicePrincipal'), true);
    assert.equal(byId(check(real()), 'AR-2').pass, true);
  });
  test('listed break-glass users are exempt', () => {
    assert.equal(real().assignments.filter((a) => a.principalType === 'User').length, 2);
    assert.equal(byId(check(real()), 'AR-2').pass, true);
  });
});

describe('AR-3 the break-glass list', () => {
  test('the same account listed twice counts once, and is reported', () => {
    const m = changed((r) => { r.breakGlassAccounts[1] = { ...r.breakGlassAccounts[0], name: r.breakGlassAccounts[0].name.toUpperCase() }; });
    assert.match(byId(check(m), 'AR-3').detail, /^1 break-glass account listed/);
    assert.match(byId(check(m), 'AR-3').detail, /is listed more than once/);
  });
  test('an empty list fails: at least two accounts are needed', () => {
    const m = changed((r) => { r.breakGlassAccounts = []; r.assignments = r.assignments.filter((a: any) => !a.breakGlass); }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(m), 'AR-3').detail, /0 break-glass accounts listed, at least 2/);
  });
  test('one account fails, with singular wording', () => {
    const m = changed((r) => { r.breakGlassAccounts.pop(); r.assignments.pop(); });
    assert.match(byId(check(m), 'AR-3').detail, /^1 break-glass account listed/);
  });
  test('a missing reason, owner or alert fails, and names what is missing', () => {
    for (const [field, words] of [['reason', /no reason/], ['owner', /no owner/], ['alertOnUse', /no alert when it is used/]] as const) {
      const m = changed((r) => { r.breakGlassAccounts[0][field] = field === 'alertOnUse' ? false : ''; });
      assert.deepEqual(failedIds(m), ['AR-3'], field);
      assert.match(byId(check(m), 'AR-3').detail, words, field);
    }
  });
  test('an account that is not excluded from conditional access fails', () => {
    const m = changed((r) => { r.breakGlassAccounts[1].excludedFrom = ['mfa-registration-campaign']; });
    assert.match(byId(check(m), 'AR-3').detail, /not excluded from conditional access on purpose/);
  });
  test('a test older than 180 days fails; one 180 days old still passes', () => {
    assert.match(byId(check(changed((r) => { r.breakGlassAccounts[0].lastTested = '2026-06-01'; })), 'AR-3').detail, /last tested 212 days ago/);
    assert.equal(byId(check(changed((r) => { r.breakGlassAccounts[0].lastTested = '2026-07-03'; })), 'AR-3').pass, true);
    assert.equal(byId(check(changed((r) => { r.breakGlassAccounts[0].lastTested = '2026-07-02'; })), 'AR-3').pass, false);
  });
  test('an account never tested fails', () => {
    const m = changed((r) => { delete r.breakGlassAccounts[0].lastTested; });
    assert.match(byId(check(m), 'AR-3').detail, /never tested/);
  });
});

describe('AR-4 only listed accounts are left out', () => {
  test('an ordinary group with emergency in its name is not mistaken for break-glass', () => {
    const m = changed((r) => { r.assignments.push({ id: 'ra-901', principal: { type: 'Group', name: 'sg-emergency-contacts' }, role: 'Reader', scope: '/subscriptions/mock-sub', mode: 'active', expires: null }); });
    assert.equal(byId(check(m), 'AR-4').pass, true);
  });
  test('an account that looks like break-glass but is not listed fails', () => {
    const m = changed((r) => { r.assignments.push({ id: 'ra-900', principal: { type: 'User', name: 'emergency-admin@mock-tenant.example' }, role: 'Reader', scope: '/subscriptions/mock-sub', mode: 'active', expires: null, needs: 'read' }); });
    assert.deepEqual(failedIds(m), ['AR-2', 'AR-4']);
    assert.match(byId(check(m), 'AR-4').detail, /ra-900.*looks like a break-glass account but is not in the list/);
  });
  test('an assignment flagged breakGlass but missing from the list fails', () => {
    const m = changed((r) => { r.assignments[2].breakGlass = true; });
    assert.match(byId(check(m), 'AR-4').detail, /ra-003/);
  });
  test('a listed account that holds no assignment fails', () => {
    const m = changed((r) => { r.assignments = r.assignments.filter((a: any) => a.id !== 'ra-007'); }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(m), 'AR-4').detail, /breakglass-2@mock-tenant\.example is listed but holds no assignment/);
  });
  test('names are matched without regard to capitals', () => {
    const m = changed((r) => { r.assignments[5].principal.name = 'BreakGlass-1@Mock-Tenant.example'; });
    assert.equal(byId(check(m), 'AR-4').pass, true);
  });
});

describe('AR-5 review age', () => {
  test('89 days passes, 90 days fails', () => {
    assert.equal(byId(check(real(), '2027-02-15'), 'AR-5').pass, true);
    assert.match(byId(check(real(), '2027-02-15'), 'AR-5').detail, /89 days ago/);
    assert.equal(byId(check(real(), '2027-02-16'), 'AR-5').pass, false);
    assert.match(byId(check(real(), '2027-02-16'), 'AR-5').detail, /90 days ago \(limit: under 90\)/);
  });
  test('a review dated in the future fails', () => {
    assert.match(byId(check(changed((r) => { r.lastAccessReview = '2027-03-01'; })), 'AR-5').detail, /in the future/);
  });
  test('a missing or invalid date fails', () => {
    for (const v of [undefined, 'last month', '2026-02-30']) {
      assert.match(byId(check(changed((r) => { r.lastAccessReview = v; })), 'AR-5').detail, /no valid date/, String(v));
    }
  });
  test('the file may set a stricter interval but never a looser one', () => {
    const loose = changed((r) => { r.reviewIntervalDays = 3650; r.lastAccessReview = '2026-01-01'; });
    assert.match(byId(check(loose), 'AR-5').detail, /limit: under 90/);
    assert.equal(byId(check(loose), 'AR-5').pass, false);
  });
  test('an interval that is not a whole number of days is an error', () => {
    for (const v of [true, '30', [7], 0, -5, 1.5]) {
      assert.throws(() => changed((r) => { r.reviewIntervalDays = v; }), /whole number of days/, JSON.stringify(v));
    }
  });
  test('the interval comes from the file, so a 30-day policy is stricter', () => {
    const m = changed((r) => { r.reviewIntervalDays = 30; });
    assert.match(byId(check(m), 'AR-5').detail, /limit: under 30/);
  });
});

describe('AR-6 expired assignments', () => {
  test('an assignment past its end date fails; one ending today passes', () => {
    const m = changed((r) => { r.assignments[1].expires = '2026-12-29'; });
    assert.deepEqual(failedIds(m), ['AR-6']);
    assert.match(byId(check(m), 'AR-6').detail, /ra-002.*ended 2026-12-29 and is still listed/);
    assert.equal(byId(check(changed((r) => { r.assignments[1].expires = '2026-12-30'; })), 'AR-6').pass, true);
  });
  test('an end date that is not a date fails', () => {
    const m = changed((r) => { r.assignments[1].expires = 'soon'; });
    assert.match(byId(check(m), 'AR-6').detail, /"soon" is not a date/);
  });
});

describe('AR-7 blast radius', () => {
  test('a write role at subscription scope reaches every resource group and fails, naming the count', () => {
    const m = changed((r) => { r.assignments[4].scope = '/subscriptions/mock-sub'; });
    assert.deepEqual(failedIds(m), ['AR-7']);
    assert.match(byId(check(m), 'AR-7').detail, /sp-deploy-pipeline can change 4 of 4 resource groups \(limit 1\)/);
  });
  test('a read-only role at subscription scope reaches nothing it can change, so it passes', () => {
    assert.equal(byId(check(real()), 'AR-7').pass, true);
  });
  test('an eligible Owner is not counted until it is activated', () => {
    assert.equal(real().assignments[0]!.mode, 'eligible');
    assert.equal(byId(check(real()), 'AR-7').pass, true);
  });
  test('reach adds up across assignments: two resource groups pass a limit of 2 and fail a limit of 1', () => {
    const two = (r: any) => { r.assignments[1].scope = '/subscriptions/mock-sub/resourceGroups/rg-app'; r.assignments.push({ id: 'ra-020', principal: { type: 'Group', name: 'sg-platform-engineers' }, role: 'Contributor', scope: '/subscriptions/mock-sub/resourceGroups/rg-data', needs: 'write' }); }; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(changed((r) => { two(r); })), 'AR-7').detail, /sg-platform-engineers can change 2 of 4 resource groups \(limit 1\)/);
    assert.equal(byId(check(changed((r) => { two(r); r.maxBlastRadius = 2; })), 'AR-7').pass, true);
  });
  test('an eligible Contributor on the whole subscription is not counted until it is activated (a stated limit of AR-7)', () => {
    const m = changed((r) => { r.assignments.push({ id: 'ra-030', principal: { type: 'Group', name: 'sg-oncall' }, role: 'Contributor', scope: '/subscriptions/mock-sub', mode: 'eligible', needs: 'write' }); });
    assert.equal(byId(check(m), 'AR-7').pass, true);
  });
  test('the file may set a stricter limit but never one looser than 2', () => {
    const wide = (r: any) => { r.assignments[4].scope = '/subscriptions/mock-sub'; r.maxBlastRadius = 9; }; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(changed(wide)), 'AR-7').detail, /4 of 4 resource groups \(limit 2\)/);
  });
  test('a scope that is neither the subscription nor a listed resource group fails, so nothing is counted wrongly', () => {
    const m = changed((r) => { r.assignments[1].scope = '/subscriptions/mock-sub/resourceGroups/rg-old'; });
    assert.match(byId(check(m), 'AR-7').detail, /ra-002.*"\/subscriptions\/mock-sub\/resourceGroups\/rg-old", which is not/);
  });
  test('resource group names match without regard to capitals', () => {
    assert.equal(byId(check(changed((r) => { r.assignments[1].scope = '/subscriptions/mock-sub/resourcegroups/RG-APP'; })), 'AR-7').pass, true);
  });
  test('with no resourceGroups list the reach cannot be counted, so it fails', () => {
    assert.match(byId(check(changed((r) => { delete r.resourceGroups; })), 'AR-7').detail, /no resourceGroups list/);
  });
  test('a role the checker does not know is treated as able to change things', () => {
    const m = changed((r) => { r.assignments[2].role = 'Some New Role'; });
    assert.match(byId(check(m), 'AR-7').detail, /sg-support-readers can change 4 of 4/);
  });
  test('listed break-glass accounts are left out', () => {
    assert.ok(real().assignments.some((a) => a.breakGlass && a.scope === '/subscriptions/mock-sub'));
    assert.equal(byId(check(real()), 'AR-7').pass, true);
  });
  test('a limit that is not a whole number is an error', () => {
    assert.throws(() => changed((r) => { r.maxBlastRadius = 0; }), /maxBlastRadius must be a whole number/);
    assert.throws(() => changed((r) => { r.maxBlastRadius = 1.5; }), /maxBlastRadius must be a whole number/);
  });
});

describe('AR-8 least privilege', () => {
  test('a role that can change things where only read is needed fails', () => {
    const m = changed((r) => { r.assignments[2].role = 'Contributor'; r.assignments[2].scope = '/subscriptions/mock-sub/resourceGroups/rg-app'; });
    assert.deepEqual(failedIds(m), ['AR-8']);
    assert.match(byId(check(m), 'AR-8').detail, /ra-003 sg-support-readers \(Contributor\) needs only read but holds a role that can change things/);
  });
  test('an assignment that does not say read or write fails', () => {
    const m = changed((r) => { delete r.assignments[1].needs; });
    assert.match(byId(check(m), 'AR-8').detail, /ra-002.*does not say whether it needs read or write/);
    assert.match(byId(check(changed((r) => { r.assignments[1].needs = 'everything'; })), 'AR-8').detail, /ra-002/);
  });
  test('the word is matched without regard to capitals', () => {
    assert.equal(byId(check(changed((r) => { r.assignments[1].needs = 'Write'; })), 'AR-8').pass, true);
  });
  test('a service principal that can hand out access fails, even when it is only eligible', () => {
    const m = changed((r) => { r.assignments.push({ id: 'ra-021', principal: { type: 'ServicePrincipal', name: 'sp-x' }, role: 'User Access Administrator', scope: '/subscriptions/mock-sub', mode: 'eligible', needs: 'write' }); });
    assert.deepEqual(failedIds(m), ['AR-8']);
    assert.match(byId(check(m), 'AR-8').detail, /ra-021 sp-x \(User Access Administrator\) is a service principal that can hand out access/);
  });
  test('a group that needs write may hold a write role', () => {
    assert.equal(byId(check(real()), 'AR-8').pass, true);
  });
  test('listed break-glass accounts are left out', () => {
    assert.equal(real().assignments.filter((a) => a.breakGlass).every((a) => a.needs === 'write'), true);
    assert.equal(byId(check(changed((r) => { delete r.assignments[5].needs; delete r.assignments[6].needs; })), 'AR-8').pass, true);
  });
});

describe('the clock is never read', () => {
  test('the same file and day always give the same findings', () => {
    assert.deepEqual(check(real()), check(real()));
  });
  test('time passing is what breaks the real file: it passes today and fails once the review is old enough', () => {
    assert.deepEqual(failedIds(real(), '2027-03-01'), ['AR-5']);
    assert.deepEqual(failedIds(real(), '2027-05-01'), ['AR-3', 'AR-5']);
  });
});
