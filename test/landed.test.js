import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineTotalUsd } from '../server/lists.js';
import { landedCost } from '../server/search/landed.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.006, `${actual} is not ${expected}`);

test('China to the US stacks normal, Section 301 and forced-labour duty on the goods alone', () => {
  const cost = landedCost({ goodsUsd: 100, from: 'CN', to: 'US', category: 'bearings' });
  near(cost.dutyRate, 0.045 + 0.375);
  near(cost.additionalDutyRate, 0.375);
  near(cost.duty, 42);
  assert.equal(cost.shipping, 35);
  assert.equal(cost.clearance, 35);
  near(cost.tax, 0.08 * (100 + 35 + 42));
  near(cost.total, 100 + 35 + 42 + 35 + 0.08 * 177);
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

test('quantity multiplies goods, duty and tax but not shipping', () => {
  const landed = landedCost({ goodsUsd: 10, from: 'CN', to: 'US', category: 'general' });
  const ten = landedCost({ goodsUsd: 100, from: 'CN', to: 'US', category: 'general' });
  near(lineTotalUsd({ landed }, 10), ten.total);
  near(lineTotalUsd({ landed }, 1), landed.total);
});

test('cheap parts keep their precision when multiplied', () => {
  const landed = landedCost({ goodsUsd: 0.0123, from: 'GB', to: 'GB', shippingUsd: 0 });
  near(lineTotalUsd({ landed }, 10_000), 123);
});
