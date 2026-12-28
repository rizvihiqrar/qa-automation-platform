import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_CONFIG, parseConfig } from '../src/config.ts';
import { InputError } from '../src/money.ts';

const throwsUnknown = (text: string, key: string): void => assert.throws(() => parseConfig(text), (e: unknown) => e instanceof InputError && e.message.includes(`unknown setting "${key}"`));

describe('config', () => {
  test('defaults: both tolerances are 0 and the warning window is 30 days', () => assert.deepEqual(DEFAULT_CONFIG, { quantityTolerance: 0, priceToleranceCents: 0, expiryWarningDays: 30 }));
  test('an empty object gives the defaults', () => assert.deepEqual(parseConfig('{}'), DEFAULT_CONFIG));
  test('all three settings', () => assert.deepEqual(parseConfig('{"quantity_tolerance":2,"price_tolerance_cents":5,"expiry_warning_days":14}'), { quantityTolerance: 2, priceToleranceCents: 5, expiryWarningDays: 14 }));
  test('a setting left out keeps its default', () => assert.deepEqual(parseConfig('{"price_tolerance_cents":3}'), { ...DEFAULT_CONFIG, priceToleranceCents: 3 }));
  test('0 is allowed for every setting', () => assert.deepEqual(parseConfig('{"quantity_tolerance":0,"price_tolerance_cents":0,"expiry_warning_days":0}'), { quantityTolerance: 0, priceToleranceCents: 0, expiryWarningDays: 0 }));
  test('a byte order mark is fine', () => assert.equal(parseConfig('\ufeff{"quantity_tolerance":1}').quantityTolerance, 1));
  test('parsing never changes the defaults', () => { parseConfig('{"quantity_tolerance":9}'); assert.equal(DEFAULT_CONFIG.quantityTolerance, 0); });
  const bad: Array<[string, RegExp]> = [
    ['', /not valid JSON/], ['{', /not valid JSON/], ['[]', /JSON object/], ['null', /JSON object/], ['5', /JSON object/], ['"x"', /JSON object/],
    ['{"quantity_tolerance":-1}', /whole number/], ['{"quantity_tolerance":1.5}', /whole number/], ['{"quantity_tolerance":"1"}', /whole number/],
    ['{"price_tolerance_cents":null}', /whole number/], ['{"expiry_warning_days":3651}', /0 to 3650/], ['{"quantity_tolerance":10000000}', /whole number/],
    ['{"qty":1}', /unknown setting "qty"/], ['{"quantity_tolerance":1,"extra":true}', /unknown setting "extra"/], ['{"quantity_tolerance":true}', /whole number/],
  ];
  for (const key of ['constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', '__proto__']) {
    test(`the inherited name ${key} is not a setting`, () => throwsUnknown(`{"${key}":1}`, key));
  }
  test('a settings file that sets __proto__ does not change the defaults', () => { assert.throws(() => parseConfig('{"__proto__":{"quantityTolerance":9}}'), InputError); assert.equal(DEFAULT_CONFIG.quantityTolerance, 0); assert.equal(({} as Record<string, unknown>).quantityTolerance, undefined); });
  for (const [text, re] of bad) test(`${JSON.stringify(text)} is refused`, () => assert.throws(() => parseConfig(text), (e: unknown) => e instanceof InputError && re.test(e.message)));
});
