import assert from 'node:assert/strict';
import { test } from 'node:test';
import { landedCost } from '../public/js/shared/landed.js';
import { roundingIn } from '../public/js/shared/money.js';
import { TAX_RATES } from '../public/js/shared/tax-rates.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.006, `${actual} is not ${expected}`);

test('China to the US stacks normal, Section 301 and forced-labour duty on the goods alone', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'CN', to: 'US', category: 'bearings' });
  near(cost.dutyRate, 0.045 + 0.375);
  near(cost.additionalDutyRate, 0.375);
  near(cost.duty, 42);
  assert.equal(cost.shipping, 35);
  assert.equal(cost.clearance, 12);
  near(cost.tax, 0.08 * (100 + 35 + 42));
  near(cost.total, 100 + 35 + 42 + 12 + 0.08 * 177);
});

test('Germany to the US tops duty up to 10% rather than adding to it', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'DE', to: 'US', category: 'bearings' });
  near(cost.dutyRate, 0.1);
  near(cost.additionalDutyRate, 0.055);
});

test('extra US duties do not apply to buyers elsewhere', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'CN', to: 'IN', category: 'bearings' });
  near(cost.dutyRate, 0.075);
  assert.equal(cost.additionalDutyRate, 0);
  near(cost.duty, 0.075 * 125); // India charges duty on freight too
  near(cost.tax, 0.18 * (100 + 25 + 9.375));
});

test('clearing a dear shipment through customs costs more than a small parcel', () => {
  const clearance = (goodsUsd) => landedCost({ goodsUsd, from: 'CN', to: 'IN' }).clearance;
  assert.equal(clearance(799), 12);
  assert.equal(clearance(800), 35);
});

test('a zero duty rate stays zero', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'US', to: 'SG', category: 'bearings' });
  assert.equal(cost.dutyRate, 0);
  assert.equal(cost.duty, 0);
  assert.equal(cost.dutyAssumed, false);
});

test('buying at home adds no duty, and no tax where listed prices include it', () => {
  const uk = landedCost({ goodsUsd: 100, from: 'GB', to: 'GB' });
  assert.equal(uk.taxIncluded, true);
  assert.equal(uk.total, 108);

  const us = landedCost({ goodsUsd: 100, from: 'US', to: 'US' });
  assert.equal(us.taxIncluded, false);
  assert.equal(us.duty, 0);
  near(us.total, 108 * 1.08);
});

test('there is no customs border inside the EU', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'DE', to: 'FR' });
  assert.equal(cost.crossBorder, false);
  assert.equal(cost.duty + cost.clearance + cost.tax, 0);
});

test('uses a shipping price quoted by the seller, including free', () => {
  const free = landedCost({ goodsUsd: 100, from: 'GB', to: 'GB', shippingUsd: 0 });
  assert.equal(free.total, 100);
  assert.equal(free.shippingQuoted, true);
});

test('says so when a country has no duty data', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'US', to: 'BR' });
  assert.equal(cost.dutyAssumed, true);
  near(cost.dutyRate, 0.05);
});

test('the lines of every breakdown add up to its total', () => {
  for (const to of Object.keys(TAX_RATES.local_tax)) {
    for (const from of ['CN', 'IN', 'DE', 'US']) {
      for (const goodsUsd of [0.0123, 3.335, 47.777, 12_345.678]) {
        const { goods, shipping, duty, clearance, tax, total } = landedCost({ goodsUsd, from, to, category: 'seals' });
        assert.equal(Math.round((goods + shipping + duty + clearance + tax) * 100) / 100, total);
      }
    }
  }
});

test('gives every line in an amount the buyer\'s currency can show, so they add up', () => {
  for (const [code, perUsd, step] of [['INR', 92.84, 1], ['JPY', 161.8, 1], ['EUR', 0.934, 0.01], ['USD', 1, 0.01]]) {
    const round = roundingIn({ code, perUsd });
    for (const goodsUsd of [0.37, 9.99, 62.2147, 5776 / 92.84, 1234.56]) {
      const cost = landedCost({ goodsUsd, from: 'CN', to: 'IN', category: 'bearings', round });
      const shown = [cost.goods, cost.shipping, cost.duty, cost.clearance, cost.tax, cost.total].map((usd) => (usd * perUsd) / step);
      for (const amount of shown) assert.ok(Math.abs(amount - Math.round(amount)) < 1e-6, `${amount} is not a whole amount in ${code}`);
      const total = shown.pop();
      assert.equal(shown.reduce((sum, amount) => sum + Math.round(amount), 0), Math.round(total));
    }
  }
});

test('keeps a price in the buyer\'s own currency as the shop lists it', () => {
  const round = roundingIn({ code: 'INR', perUsd: 92.84 });
  assert.equal(Math.round(landedCost({ goodsUsd: 5776 / 92.84, from: 'IN', to: 'IN', shippingUsd: 0, round }).total * 92.84 * 100) / 100, 5776);
});
