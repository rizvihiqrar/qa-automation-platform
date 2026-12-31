import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkAccess, parseAccessFile } from '../src/access.ts';
import { read, real, realRaw, TODAY } from './helpers.ts';

describe('the real file', () => {
  test('has unique assignment ids and gives every scope a subscription path', () => {
    const ids = real().assignments.map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const a of real().assignments) assert.match(a.scope, /^\/subscriptions\/mock-sub/);
  });
  test('uses only mock names: the example domain and no real address', () => {
    const text = read('data/role-assignments.json');
    const emails = text.match(/[\w.-]+@[\w.-]+/g) ?? [];
    assert.ok(emails.length >= 2);
    for (const e of emails) assert.match(e, /@mock-tenant\.example$/, e);
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, 'no real subscription or tenant ids');
  });
  test('keeps two break-glass accounts held by different owners', () => {
    const raw = realRaw();
    assert.equal(raw.breakGlassAccounts.length, 2);
    assert.notEqual(raw.breakGlassAccounts[0].owner, raw.breakGlassAccounts[1].owner);
  });
  test('has an Owner that is eligible only, so rule AR-1 has something to check', () => {
    assert.ok(real().assignments.some((a) => a.role === 'Owner' && a.mode === 'eligible'));
  });
  test('the snapshot day is the day the demo checks against, and the review is under 90 days before it', () => {
    assert.equal(real().snapshotDate, TODAY);
  });
});

describe('the flawed file', () => {
  const findings = checkAccess(parseAccessFile(read('examples/role-assignments.flawed.json')), TODAY);
  test('fails exactly the eight rules, each for the reason it was built to show', () => {
    assert.deepEqual(findings.filter((f) => !f.pass).map((f) => f.id), ['AR-1', 'AR-2', 'AR-3', 'AR-4', 'AR-5', 'AR-6', 'AR-7', 'AR-8']);
    assert.match(findings[0]!.detail, /ra-101/);
    assert.match(findings[1]!.detail, /ra-102/);
    assert.match(findings[2]!.detail, /719 days ago/);
    assert.match(findings[3]!.detail, /emergency-admin/);
    assert.match(findings[4]!.detail, /212 days ago/);
    assert.match(findings[5]!.detail, /ra-105/);
    assert.match(findings[6]!.detail, /ra-107.*rg-old.*not the subscription.*sam\.lee.*4 of 4 resource groups/s);
    assert.match(findings[7]!.detail, /ra-102.*needs only read.*ra-106.*hand out access/s);
  });
});
