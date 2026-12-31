const formatters = new Map();
function formatter(key, create) {
  if (!formatters.has(key)) formatters.set(key, create());
  return formatters.get(key);
}

export const money = (amount, currency) =>
  formatter(currency, () => new Intl.NumberFormat(undefined, { style: 'currency', currency })).format(amount);

/** A US dollar amount shown in the buyer's currency. */
export const local = (usd, currency) => money(usd * currency.perUsd, currency.code);

export const number = (value) => formatter('number', () => new Intl.NumberFormat()).format(value);

export const percent = (share) =>
  formatter('percent', () => new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })).format(share);

export const date = (value) =>
  formatter('date', () => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })).format(new Date(value));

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
