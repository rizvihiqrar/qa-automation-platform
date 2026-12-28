import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { workingDays } from '../src/generate.ts';
import { openReadOnly } from '../src/runner.ts';
import { Hand, refs, runNamed, sharedDb } from './helpers.ts';

const problem = sharedDb(true);
const clean = sharedDb(false);
const seededKeys = (q: string): string[] => problem.seeded.filter((s) => s.query === q).map((s) => s.key).sort();
const PROBLEM_QUERIES = ['upload-gaps', 'late-entries', 'duplicate-lines', 'cost-drift', 'closed-order-charges', 'row-count-mismatch'];

describe('each query finds exactly what was seeded', () => {
  for (const q of PROBLEM_QUERIES) {
    test(`${q}: the seeded problems and nothing else`, () => assert.deepEqual(refs(runNamed(problem.file, q)).sort(), seededKeys(q)));
    test(`${q}: nothing on the clean database`, () => assert.deepEqual(runNamed(clean.file, q).rows, []));
  }
  test('the six queries find 20 problems between them', () => {
    assert.equal(PROBLEM_QUERIES.reduce((n, q) => n + runNamed(problem.file, q).rows.length, 0), problem.seeded.length);
  });
  test('a late line is never also a closed-order charge', () => {
    const late = new Set(refs(runNamed(problem.file, 'late-entries')));
    for (const r of refs(runNamed(problem.file, 'closed-order-charges'))) assert.ok(!late.has(r), r);
  });
  test('a duplicate pair is never reported as late or closed', () => {
    const lines = new Set([...refs(runNamed(problem.file, 'late-entries')), ...refs(runNamed(problem.file, 'closed-order-charges'))]);
    for (const r of refs(runNamed(problem.file, 'duplicate-lines'))) for (const id of r.split(',')) assert.ok(!lines.has(id), id);
  });
});

describe('upload-gaps', () => {
  const gaps = (h: Hand): string[] => refs(runNamed(h.done(), 'upload-gaps'));
  test('a missing weekday between two uploads', () => {
    assert.deepEqual(gaps(new Hand().upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-07 18:00:00', 0)), ['2026-01-06']);
  });
  test('a weekend is not a gap', () => {
    assert.deepEqual(gaps(new Hand().upload(1, '2026-01-09 18:00:00', 0).upload(2, '2026-01-12 18:00:00', 0)), []);
  });
  test('a listed holiday is not a gap', () => {
    assert.deepEqual(gaps(new Hand().holiday('2026-01-06').upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-07 18:00:00', 0)), []);
  });
  test('a holiday does not hide the other missing days', () => {
    assert.deepEqual(gaps(new Hand().holiday('2026-01-07').upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-09 18:00:00', 0)), ['2026-01-06', '2026-01-08']);
  });
  test('a run of missing days is listed day by day', () => {
    assert.equal(gaps(new Hand().upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-09 18:00:00', 0)).length, 3);
  });
  test('the first and last upload days are never gaps', () => {
    assert.deepEqual(gaps(new Hand().upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-06 18:00:00', 0)), []);
  });
  test('a gap across a weekend counts only the weekdays', () => {
    assert.deepEqual(gaps(new Hand().upload(1, '2026-01-08 18:00:00', 0).upload(2, '2026-01-13 18:00:00', 0)), ['2026-01-09', '2026-01-12']);
  });
  test('two uploads on the same day are one day', () => {
    assert.deepEqual(gaps(new Hand().upload(1, '2026-01-05 09:00:00', 0).upload(2, '2026-01-05 18:00:00', 0).upload(3, '2026-01-06 18:00:00', 0)), []);
  });
  test('a late-night upload counts for its own day', () => {
    assert.deepEqual(gaps(new Hand().upload(1, '2026-01-05 23:59:59', 0).upload(2, '2026-01-06 00:00:00', 0)), []);
  });
  test('one upload alone has no gap', () => assert.deepEqual(gaps(new Hand().upload(1, '2026-01-05 18:00:00', 0)), []));
  test('no uploads at all gives no gap and no error', () => assert.deepEqual(gaps(new Hand()), []));
  test('the weekday is named', () => {
    const r = runNamed(new Hand().upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-09 18:00:00', 0).done(), 'upload-gaps');
    assert.deepEqual(r.rows.map((x) => x.weekday), ['Tuesday', 'Wednesday', 'Thursday']);
  });
  test('the gaps come out in date order', () => {
    const g = refs(runNamed(problem.file, 'upload-gaps'));
    assert.deepEqual(g, [...g].sort());
  });
});

describe('late-entries', () => {
  const late = (workDate: string, entered: string): string[] => {
    const h = new Hand().order('WO-1', workDate).upload(1, `${entered.slice(0, 10)} 18:00:00`, 1).line({ id: 1, upload: 1, order: 'WO-1', at: entered });
    return refs(runNamed(h.done(), 'late-entries'));
  };
  test('5 days after the work date is on time', () => assert.deepEqual(late('2026-01-05', '2026-01-10 10:00:00'), []));
  test('6 days after the work date is late', () => assert.deepEqual(late('2026-01-05', '2026-01-11 10:00:00'), ['1']));
  test('the time of day does not move the limit', () => assert.deepEqual(late('2026-01-05', '2026-01-10 23:59:59'), []));
  test('the same day is on time', () => assert.deepEqual(late('2026-01-05', '2026-01-05 09:00:00'), []));
  test('an entry before the work date is not late', () => assert.deepEqual(late('2026-01-05', '2026-01-02 09:00:00'), []));
  test('a long delay reports the days late', () => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-02-04 18:00:00', 1).line({ id: 1, upload: 1, order: 'WO-1', at: '2026-02-04 10:00:00' });
    assert.equal(runNamed(h.done(), 'late-entries').rows[0]?.days_late, 30);
  });
  test('only the late line of an order is reported', () => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', 1).upload(2, '2026-01-20 18:00:00', 1)
      .line({ id: 1, upload: 1, order: 'WO-1', at: '2026-01-05 10:00:00' }).line({ id: 2, upload: 2, order: 'WO-1', part: 'P-2', at: '2026-01-20 10:00:00' });
    assert.deepEqual(refs(runNamed(h.done(), 'late-entries')), ['2'] );
  });
  test('the row carries the order, the part and the amount', () => {
    const h = new Hand().order('WO-9', '2026-01-05').upload(1, '2026-01-20 18:00:00', 1).line({ id: 7, upload: 1, order: 'WO-9', part: 'P-2', amount: 777, at: '2026-01-20 10:00:00' });
    const row = runNamed(h.done(), 'late-entries').rows[0];
    assert.deepEqual([row?.line_id, row?.work_order_id, row?.part_code, row?.amount_cents, row?.entered_on], [7, 'WO-9', 'P-2', 777, '2026-01-20']);
  });
});

describe('duplicate-lines', () => {
  const base = { upload: 1, order: 'WO-1', at: '2026-01-05 10:00:00' };
  const dups = (fill: (h: Hand) => void): string[] => {
    const h = new Hand().order('WO-1', '2026-01-05').order('WO-2', '2026-01-05').upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-06 18:00:00', 0);
    fill(h);
    return refs(runNamed(h.done(), 'duplicate-lines'));
  };
  test('two identical lines are one duplicate group', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base })), ['1,2']));
  test('three copies are one group with 3 copies', () => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', 0);
    h.line({ id: 1, ...base }).line({ id: 2, ...base }).line({ id: 3, ...base });
    const r = runNamed(h.done(), 'duplicate-lines');
    assert.deepEqual([r.rows.length, r.rows[0]?.copies, r.rows[0]?.ref], [1, 3, '1,2,3']);
  });
  test('a different cost is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base, cost: 1001 })), []));
  test('a different amount is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base, amount: 1401 })), []));
  test('a different quantity is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base, qty: 2 })), []));
  test('a different part is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base, part: 'P-2' })), []));
  test('a different order is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base, order: 'WO-2' })), []));
  test('one second apart is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base, at: '2026-01-05 10:00:01' })), []));
  test('a copy in the next upload is found, and says it spans 2 uploads', () => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-06 18:00:00', 0);
    h.line({ id: 1, ...base }).line({ id: 2, ...base, upload: 2 });
    assert.equal(runNamed(h.done(), 'duplicate-lines').rows[0]?.uploads_used, 2);
  });
  test('two separate groups are two rows', () => {
    assert.deepEqual(dups((h) => h.line({ id: 1, ...base }).line({ id: 2, ...base }).line({ id: 3, ...base, order: 'WO-2' }).line({ id: 4, ...base, order: 'WO-2' })), ['1,2', '3,4']);
  });
  test('the ids come out in order even with an index that sorts them the other way', () => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', 0);
    h.db.exec('CREATE INDEX dup_desc ON upload_lines(work_order_id, part_code, qty, amount_cents, cost_cents, entered_at, id DESC)');
    h.line({ id: 5, ...base }).line({ id: 2, ...base }).line({ id: 9, ...base }).line({ id: 1, ...base });
    assert.deepEqual(refs(runNamed(h.done(), 'duplicate-lines')), ['1,2,5,9']);
  });
  test('a single line is not a duplicate', () => assert.deepEqual(dups((h) => h.line({ id: 1, ...base })), []));
});

describe('cost-drift', () => {
  const drift = (fill: (h: Hand) => void): ReturnType<typeof runNamed> => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', 0);
    fill(h);
    return runNamed(h.done(), 'cost-drift');
  };
  const many = (h: Hand, n: number, cost: number, o: { qty?: number; part?: string; month?: string; from?: number } = {}): void => {
    for (let i = 0; i < n; i += 1) h.line({ id: (o.from ?? 0) + i + 1, upload: 1, order: 'WO-1', part: o.part ?? 'P-1', qty: o.qty ?? 1, cost, at: `${o.month ?? '2026-01'}-${String(5 + i).padStart(2, '0')} 10:00:00` });
  };
  test('exactly 10 percent over is not flagged', () => assert.deepEqual(drift((h) => many(h, 5, 1100)).rows, []));
  test('just over 10 percent is flagged', () => assert.deepEqual(refs(drift((h) => many(h, 5, 1101))), ['P-1 2026-01']));
  test('under the baseline is not flagged', () => assert.deepEqual(drift((h) => many(h, 5, 700)).rows, []));
  test('4 lines are too few to judge', () => assert.deepEqual(drift((h) => many(h, 4, 2000)).rows, []));
  test('5 lines are enough', () => assert.equal(drift((h) => many(h, 5, 2000)).rows.length, 1));
  test('the cost is divided by the quantity', () => assert.deepEqual(drift((h) => many(h, 5, 2200, { qty: 2 })).rows, []));
  test('a quantity of 2 with a high cost is flagged', () => assert.equal(drift((h) => many(h, 5, 2600, { qty: 2 })).rows.length, 1));
  test('months are judged separately', () => {
    const r = drift((h) => { many(h, 5, 1200, { month: '2026-01' }); many(h, 5, 1000, { month: '2026-02', from: 10 }); });
    assert.deepEqual(refs(r), ['P-1 2026-01']);
  });
  test('a bad month is not diluted by a good one', () => {
    const r = drift((h) => { many(h, 5, 1000, { month: '2026-01' }); many(h, 5, 1300, { month: '2026-02', from: 10 }); });
    assert.deepEqual(refs(r), ['P-1 2026-02']);
  });
  test('parts are judged against their own baselines', () => {
    const r = drift((h) => { many(h, 5, 1000, { part: 'P-1' }); many(h, 5, 1000, { part: 'P-2', from: 10 }); });
    assert.deepEqual(refs(r), ['P-2 2026-01']);
  });
  test('the row reports the baseline, the average and the percent over', () => {
    const row = drift((h) => many(h, 5, 1200)).rows[0];
    assert.deepEqual([row?.baseline_cost_cents, row?.avg_unit_cost_cents, row?.percent_over_baseline, row?.lines], [1000, 1200, 20, 5]);
  });
  test('the average of the month decides, not one high line', () => {
    assert.deepEqual(drift((h) => { many(h, 4, 1000); h.line({ id: 9, upload: 1, order: 'WO-1', cost: 1400, at: '2026-01-20 10:00:00' }); }).rows, []);
  });
});

describe('closed-order-charges', () => {
  const closed = (entered: string, status: 'open' | 'closed' = 'closed'): string[] => {
    const h = new Hand().order('WO-1', '2026-01-05', status, status === 'closed' ? '2026-01-06 09:00:00' : null).upload(1, '2026-01-07 18:00:00', 1);
    h.line({ id: 1, upload: 1, order: 'WO-1', at: entered });
    return refs(runNamed(h.done(), 'closed-order-charges'));
  };
  test('a line entered after the close is flagged', () => assert.deepEqual(closed('2026-01-07 10:00:00'), ['1']));
  test('one second after the close is flagged', () => assert.deepEqual(closed('2026-01-06 09:00:01'), ['1']));
  test('entered at the very second of the close is not flagged', () => assert.deepEqual(closed('2026-01-06 09:00:00'), []));
  test('a line entered before the close is fine', () => assert.deepEqual(closed('2026-01-05 15:00:00'), []));
  test('an open order never has this problem', () => assert.deepEqual(closed('2026-03-01 10:00:00', 'open'), []));
  test('the row carries the close time and the entry time', () => {
    const h = new Hand().order('WO-1', '2026-01-05', 'closed', '2026-01-06 09:00:00').upload(1, '2026-01-07 18:00:00', 1).line({ id: 1, upload: 1, order: 'WO-1', at: '2026-01-07 10:00:00' });
    const row = runNamed(h.done(), 'closed-order-charges').rows[0];
    assert.deepEqual([row?.closed_at, row?.entered_at], ['2026-01-06 09:00:00', '2026-01-07 10:00:00']);
  });
});

describe('row-count-mismatch', () => {
  const mismatch = (declared: number, actual: number): ReturnType<typeof runNamed> => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', declared);
    for (let i = 0; i < actual; i += 1) h.line({ id: i + 1, upload: 1, order: 'WO-1', at: `2026-01-05 10:00:0${i}` });
    return runNamed(h.done(), 'row-count-mismatch');
  };
  test('matching counts are fine', () => assert.deepEqual(mismatch(3, 3).rows, []));
  test('fewer lines than declared is flagged with a negative difference', () => assert.equal(mismatch(3, 2).rows[0]?.difference, -1));
  test('more lines than declared is flagged with a positive difference', () => assert.equal(mismatch(1, 2).rows[0]?.difference, 1));
  test('an empty upload that says 0 is fine', () => assert.deepEqual(mismatch(0, 0).rows, []));
  test('an empty upload that says 3 is flagged', () => assert.deepEqual([mismatch(3, 0).rows[0]?.declared_rows, mismatch(3, 0).rows[0]?.actual_rows], [3, 0]));
  test('the file name is the key', () => assert.deepEqual(refs(mismatch(2, 1)), ['lines-1.csv']));
});

describe('usage-by-day', () => {
  const usage = (fill: (h: Hand) => void): Array<Record<string, unknown>> => {
    const h = new Hand().order('WO-1', '2026-01-05');
    fill(h);
    return runNamed(h.done(), 'usage-by-day').rows;
  };
  test('a day with no upload shows 0 files and 0 lines', () => {
    const rows = usage((h) => h.upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-07 18:00:00', 0));
    assert.deepEqual(rows.map((r) => [r.day, r.files, r.lines]), [['2026-01-05', 1, 0], ['2026-01-06', 0, 0], ['2026-01-07', 1, 0]]);
  });
  test('weekends and holidays are left out', () => {
    const rows = usage((h) => h.holiday('2026-01-06').upload(1, '2026-01-05 18:00:00', 0).upload(2, '2026-01-12 18:00:00', 0));
    assert.deepEqual(rows.map((r) => r.day), ['2026-01-05', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-12']);
  });
  test('lines, amounts and costs add up per day', () => {
    const rows = usage((h) => h.upload(1, '2026-01-05 18:00:00', 2).line({ id: 1, upload: 1, order: 'WO-1', amount: 100, cost: 60, at: '2026-01-05 10:00:00' }).line({ id: 2, upload: 1, order: 'WO-1', part: 'P-2', amount: 50, cost: 20, at: '2026-01-05 11:00:00' }));
    assert.deepEqual([rows[0]?.lines, rows[0]?.amount_cents, rows[0]?.cost_cents], [2, 150, 80]);
  });
  test('two files on one day are 2 files', () => {
    assert.equal(usage((h) => h.upload(1, '2026-01-05 09:00:00', 0).upload(2, '2026-01-05 18:00:00', 0))[0]?.files, 2);
  });
  test('lines are counted on the day of the upload, not the day entered', () => {
    const rows = usage((h) => h.upload(1, '2026-01-06 18:00:00', 1).upload(2, '2026-01-05 18:00:00', 0).line({ id: 1, upload: 1, order: 'WO-1', at: '2026-01-02 10:00:00' }));
    assert.deepEqual(rows.map((r) => [r.day, r.lines]), [['2026-01-05', 0], ['2026-01-06', 1]]);
  });
  test('an empty database gives no rows', () => assert.deepEqual(usage(() => {}), []));
  test('the real database has a row for every working day', () => {
    assert.deepEqual(runNamed(problem.file, 'usage-by-day').rows.map((r) => r.day), workingDays());
  });
  test('the seeded gap days show 0 lines', () => {
    const zero = runNamed(problem.file, 'usage-by-day').rows.filter((r) => r.lines === 0).map((r) => r.day);
    assert.deepEqual(zero, seededKeys('upload-gaps'));
  });
  test('the clean database has no empty day', () => {
    assert.deepEqual(runNamed(clean.file, 'usage-by-day').rows.filter((r) => r.lines === 0), []);
  });
  test('the lines add up to all the lines in the database', () => {
    const total = runNamed(problem.file, 'usage-by-day').rows.reduce((n, r) => n + Number(r.lines), 0);
    const db = openReadOnly(problem.file);
    const all = Number(db.prepare('SELECT count(*) AS n FROM upload_lines').get()?.n);
    db.close();
    assert.equal(total, all);
  });
});

describe('usage-by-uploader', () => {
  test('counts files and lines per account', () => {
    const h = new Hand().order('WO-1', '2026-01-05').upload(1, '2026-01-05 18:00:00', 1, 'dispatch-a').upload(2, '2026-01-06 18:00:00', 0, 'dispatch-a').upload(3, '2026-01-07 18:00:00', 1, 'night-batch')
      .line({ id: 1, upload: 1, order: 'WO-1', at: '2026-01-05 10:00:00' }).line({ id: 2, upload: 3, order: 'WO-1', part: 'P-2', at: '2026-01-07 10:00:00' });
    const rows = runNamed(h.done(), 'usage-by-uploader').rows;
    assert.deepEqual(rows.map((r) => [r.uploaded_by, r.files, r.lines, r.last_upload]), [['dispatch-a', 2, 1, '2026-01-06 18:00:00'], ['night-batch', 1, 1, '2026-01-07 18:00:00']]);
  });
  test('an account with files but no lines is still listed', () => {
    assert.deepEqual(runNamed(new Hand().upload(1, '2026-01-05 18:00:00', 0, 'night-batch').done(), 'usage-by-uploader').rows.map((r) => r.lines), [0]);
  });
  test('no uploads, no rows', () => assert.deepEqual(runNamed(new Hand().done(), 'usage-by-uploader').rows, []));
  test('the real database has three accounts', () => assert.equal(runNamed(problem.file, 'usage-by-uploader').rows.length, 3));
});
