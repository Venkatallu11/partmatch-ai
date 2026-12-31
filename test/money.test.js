import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePrice, toUsd } from '../public/js/shared/money.js';

const cases = [
  // text, market currency, amount, currency
  ['$1,299.00', 'USD', 1299, 'USD'],
  ['$12.5', 'USD', 12.5, 'USD'],
  ['1.299,00 €', 'EUR', 1299, 'EUR'],
  ['12,50 €', 'EUR', 12.5, 'EUR'],
  ['1.299 €', 'EUR', 1299, 'EUR'],
  ['1 299,95 €', 'EUR', 1299.95, 'EUR'],
  ['1\u202f299,95\u00a0€', 'EUR', 1299.95, 'EUR'],
  ['₹1,23,456.00', 'INR', 123456, 'INR'],
  ['₹850', 'INR', 850, 'INR'],
  ['Rs. 1,450', 'INR', 1450, 'INR'],
  ['£9.99', 'GBP', 9.99, 'GBP'],
  ['AED 1,050.75', 'AED', 1050.75, 'AED'],
  ['￥1,280', 'JPY', 1280, 'JPY'],
  ['¥88.00', 'CNY', 88, 'CNY'],
  ['$45.00', 'AUD', 45, 'AUD'], // a plain $ in Australia is an Australian dollar
  ['US$45.00', 'AUD', 45, 'USD'],
  ['$45.00', 'INR', 45, 'USD'],
  ['€20.00', 'GBP', 20, 'EUR'],
  ['1.234.567 €', 'EUR', 1234567, 'EUR'],
  ['$0.125', 'USD', 0.125, 'USD'],
  ['$10.00 - $20.00', 'USD', 10, 'USD'],
  ['$12.99 2 for $20', 'USD', 12.99, 'USD'],
];

for (const [text, market, amount, currency] of cases) {
  test(`reads "${text}" in a ${market} market`, () => {
    assert.deepEqual(parsePrice(text, market), { amount, currency });
  });
}

test('gives up rather than guessing', () => {
  assert.equal(parsePrice('Call for price', 'USD'), null);
  assert.equal(parsePrice('', 'USD'), null);
  assert.equal(parsePrice(undefined, 'USD'), null);
  assert.equal(parsePrice('$0.00', 'USD'), null);
  assert.equal(parsePrice('$24.99/mo', 'USD'), null);
  assert.equal(parsePrice('¥500', 'USD'), null); // yen or yuan?
});

test('converts to US dollars', () => {
  const rates = { INR: 80, USD: 1 };
  assert.equal(toUsd({ amount: 8000, currency: 'INR' }, rates), 100);
  assert.equal(toUsd({ amount: 5, currency: 'USD' }, rates), 5);
  assert.equal(toUsd({ amount: 5, currency: 'XYZ' }, rates), null);
});
