import { decimalsOf } from './shared/money.js';

const formatters = new Map();
function formatter(key, create) {
  if (!formatters.has(key)) formatters.set(key, create());
  return formatters.get(key);
}

const amountIn = (currency, digits) =>
  formatter(`${currency}${digits}`, () =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }),
  );

/** An amount as a shop lists it: "$42.50", or "₹5,776". */
export const money = (amount, currency) => amountIn(currency, Number.isInteger(amount) ? decimalsOf(currency) : 2).format(amount);

/** A US dollar amount shown in the buyer's currency. */
export const local = (usd, { code, perUsd }) => amountIn(code, decimalsOf(code)).format(usd * perUsd);

export const number = (value) => formatter('number', () => new Intl.NumberFormat()).format(value);

export const percent = (share) =>
  formatter('percent', () => new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })).format(share);

export const date = (value) =>
  formatter('date', () => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })).format(new Date(value));

export const dayAndMonth = (value) =>
  formatter('day', () => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })).format(new Date(value));

export const dateTime = (value) =>
  formatter('time', () => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })).format(new Date(value));

export const plural = (count, one, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`;

export const days = ({ min, max }) => `${min}–${max} days`;

export const countryName = (code) => {
  if (!code) return 'an unknown country';
  try {
    return formatter('country', () => new Intl.DisplayNames(['en'], { type: 'region' })).of(code);
  } catch {
    return code;
  }
};
