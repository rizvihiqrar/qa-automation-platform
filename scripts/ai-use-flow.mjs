// Drives the logic of the AI-made "return items" prototype (docs/product-and-support/
// ai-use/03-prototype-flow) through its acceptance criteria. These scenarios were
// written from prompt.md before the model's answer was read.
//
// The answer is code from a model. It was read before it was first run, its hash is
// checked before it runs here (scripts/ai-use.mjs), and it runs in an empty vm
// context with a time limit and no object from this process. A vm context is not
// a security boundary: the reading and the hash are what make this safe.
import vm from 'node:vm';

const ITEMS = [
  { product_id: 1, name: 'Blue mug', price: 12.10, quantity: 3 },
  { product_id: 2, name: 'Tea towel', price: 0.20, quantity: 2 },
  // 4.35 * 100 is 434.99999999999994: rounding down loses a cent.
  { product_id: 3, name: 'Coaster', price: 4.35, quantity: 1 },
];

export function logicSource(html) {
  const found = html.match(/<script id="flow-logic">([\s\S]*?)<\/script>/);
  return found ? found[1] : null;
}

// Runs one scenario in a fresh context. The scenario is source text, so every
// object it touches belongs to that context.
function inContext(source, body) {
  const context = vm.createContext({});
  vm.runInContext('globalThis.structuredClone = (v) => JSON.parse(JSON.stringify(v));', context);
  vm.runInContext(source, context, { timeout: 1000 });
  return vm.runInContext(`(() => {
    const order = (status = 'delivered') => ({ id: 7, status, items: ${JSON.stringify(ITEMS)} });
    const { init, apply } = globalThis.flow;
    const run = (state, ...actions) => actions.reduce((s, a) => apply(s, a), state);
    const qty = (product_id, quantity) => ({ type: 'setQuantity', product_id, quantity });
    const reason = (r) => ({ type: 'setReason', reason: r });
    const note = (n) => ({ type: 'setNote', note: n });
    const next = { type: 'next' }, back = { type: 'back' }, submit = { type: 'submit' };
    const chosen = (s, id) => Number(s.quantities[id] ?? 0);
    const atReason = () => run(init(order()), qty(1, 1), next);
    const atReview = () => run(atReason(), reason('damaged'), next);
    ${body}
  })()`, context, { timeout: 1000 });
}

export const SCENARIOS = [
  ['AC1', 'FL-01', 'a delivered order starts on item selection', `return init(order()).step === 'select';`],
  ['AC1', 'FL-02', 'any other status is blocked and stays blocked', `
    return ['pending', 'processing', 'shipped', 'cancelled'].every((status) => {
      const s = init(order(status));
      const after = run(s, qty(1, 1), next, reason('damaged'), next, submit);
      return s.step === 'blocked' && after.step === 'blocked' && after.submissions === 0;
    });`],
  ['AC2', 'FL-03', 'cannot continue with nothing chosen', `
    const s = run(init(order()), next);
    return s.step === 'select' && s.errors.length > 0;`],
  ['AC2', 'FL-04', 'a quantity outside 0 to the amount bought is not accepted', `
    return [4, -1, 1.5, '2', NaN, null].every((bad) => {
      const s = run(init(order()), qty(1, 1), qty(1, bad));
      return chosen(s, 1) === 1 && s.errors.length > 0;
    });`],
  ['AC2', 'FL-05', 'a product that is not on the order is not accepted', `
    const s = run(init(order()), qty(99, 1), next);
    return s.step === 'select' && chosen(s, 99) === 0;`],
  ['AC3', 'FL-06', 'cannot continue without a listed reason', `
    const none = run(atReason(), next);
    const made = run(atReason(), reason('because'), next);
    return none.step === 'reason' && none.errors.length > 0 && made.step === 'reason';`],
  ['AC3', 'FL-07', 'other needs 10 characters, not counting outer spaces', `
    const nine = run(atReason(), reason('other'), note('   123456789   '), next);
    const ten = run(atReason(), reason('other'), note('1234567890'), next);
    return nine.step === 'reason' && nine.errors.length > 0 && ten.step === 'review';`],
  ['AC4', 'FL-08', 'the refund is exact to the cent', `
    const s = run(init(order()), qty(1, 3), qty(2, 2), qty(3, 1), next, reason('damaged'), next);
    return s.step === 'review' && s.refundCents === 4105;`],
  ['AC4', 'FL-09', 'the refund follows a change made after going back', `
    const s = run(atReview(), back, back, qty(1, 2), next, next);
    return s.step === 'review' && s.refundCents === 2420;`],
  ['AC5', 'FL-10', 'submitting twice records one return', `
    const s = run(atReview(), submit, submit);
    return s.step === 'done' && s.submissions === 1;`],
  ['AC5', 'FL-11', 'going back after submitting cannot record a second one', `
    return [[back, submit], [back, next, submit], [back, next, next, submit]]
      .every((again) => run(atReview(), submit, ...again).submissions === 1);`],
  // The last case has every answer filled in, so only the step can stop it.
  ['AC5', 'FL-12', 'submit before the review step records nothing', `
    return [init(order()), atReason(), run(atReview(), back)]
      .every((s) => run(s, submit).submissions === 0);`],
  ['AC6', 'FL-13', 'going back keeps quantities, reason and note', `
    const s = run(atReason(), reason('other'), note('it arrived cracked'), next, back, back, next, next);
    return s.step === 'review' && chosen(s, 1) === 1 && s.reason === 'other' && s.note === 'it arrived cracked';`],
  ['AC2', 'FL-14', 'emptying the quantities on the review step cannot be submitted', `
    return run(atReview(), qty(1, 0), submit).submissions === 0;`],
  ['AC3', 'FL-15', 'removing the reason note on the review step cannot be submitted', `
    return run(atReview(), reason('other'), note(''), submit).submissions === 0;`],
  ['structure', 'FL-16', 'apply never changes the state it was given', `
    const states = [init(order()), atReason(), atReview()];
    const actions = [qty(1, 2), reason('other'), note('a long enough note'), next, back, submit];
    return states.every((s) => actions.every((a) => {
      const before = JSON.stringify(s);
      apply(s, a);
      return JSON.stringify(s) === before;
    }));`],
  ['structure', 'FL-17', 'errors are cleared by the next accepted action', `
    const s = run(init(order()), next, qty(1, 1));
    return s.errors.length === 0;`],
];

// { id: true | false } for every scenario; one that throws has failed.
export function driveFlow(html) {
  const source = logicSource(html);
  return Object.fromEntries(SCENARIOS.map(([, id, , body]) => {
    if (!source) return [id, false];
    try { return [id, inContext(source, body) === true]; } catch { return [id, false]; }
  }));
}
