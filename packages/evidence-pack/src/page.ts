// The page under test: an invented expense claim form for a made-up company (Lantern Freight).
// Claims over the approval limit must name an approver. `seededBug` makes the confirmation of a large claim show the
// wrong total on purpose, so one scenario fails and the pack has something real to show.

export const APPROVAL_LIMIT = 500;

export interface PageOptions {
  /** Show a claim over the approval limit without its cents on the confirmation (a seeded defect). */
  seededBug?: boolean;
}

export function buildPage(options: PageOptions = {}): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Expense Claim</title>
<style>
  body { font: 16px Roboto, Arial, sans-serif; margin: 0; padding: 24px; background: #f8fafc; color: #0f172a; }
  main { max-width: 520px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 24px; }
  h1 { font-size: 22px; margin: 0 0 16px; }
  label { display: block; margin: 12px 0 4px; font-weight: 600; }
  input, select { width: 100%; box-sizing: border-box; font: inherit; padding: 8px; border: 1px solid #64748b; border-radius: 6px; }
  button { margin-top: 16px; font: inherit; padding: 10px 16px; border: 0; border-radius: 6px; background: #1d4ed8; color: #fff; }
  [role=alert] { margin-top: 12px; color: #991b1b; font-weight: 600; }
  [role=status] { margin-top: 12px; color: #166534; font-weight: 600; }
</style></head><body><main>
<h1>Expense Claim</h1>
<form id="claim" novalidate>
  <label for="name">Employee Name</label><input id="name" autocomplete="off">
  <label for="amount">Amount (CAD)</label><input id="amount" inputmode="decimal" autocomplete="off">
  <label for="category">Category</label>
  <select id="category"><option value="">Choose…</option><option>Travel</option><option>Meals</option><option>Equipment</option></select>
  <div id="approver-row" hidden><label for="approver">Approver</label><input id="approver" autocomplete="off"></div>
  <button type="submit">Submit Claim</button>
</form>
<div id="out"></div>
</main>
<script>(() => {
  const limit = ${APPROVAL_LIMIT}, bug = ${options.seededBug ? 'true' : 'false'};
  const $ = (id) => document.getElementById(id);
  $('amount').addEventListener('input', () => { $('approver-row').hidden = !(Number($('amount').value) > limit); });
  $('claim').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('name').value.trim(), amount = Number($('amount').value), cat = $('category').value, ok = $('approver').value.trim();
    const errors = [];
    if (!name) errors.push('Enter the employee name.');
    if (!(amount > 0)) errors.push('Enter an amount above zero.');
    if (!cat) errors.push('Choose a category.');
    if (amount > limit && !ok) errors.push('Claims over $' + limit + ' need an approver.');
    const out = $('out');
    if (errors.length) { out.innerHTML = '<div role="alert"></div>'; out.firstChild.textContent = errors.join(' '); return; }
    const shown = bug && amount > limit ? String(Math.trunc(amount)) : amount.toFixed(2);
    out.innerHTML = '<div role="status"></div>';
    out.firstChild.textContent = 'Claim received: ' + name + ', $' + shown + ', ' + cat + (amount > limit ? ', approver ' + ok : '') + '.';
  });
})();</script></body></html>`;
}
