// Reads prices the way shops print them: "$1,299.00", "1.299,00 €", "₹1,23,456",
// "￥1,280". Getting the currency or the decimal mark wrong would rank the wrong
// offer first, so anything ambiguous returns null rather than a guess.

const CURRENCY_MARKS = [
  [/US\s?\$|\bUSD\b/i, 'USD'],
  [/AU?\s?\$|\bAUD\b/i, 'AUD'],
  [/CA?\s?\$|\bCAD\b/i, 'CAD'],
  [/NZ\s?\$|\bNZD\b/i, 'NZD'],
  [/S\s?\$|\bSGD\b/i, 'SGD'],
  [/HK\s?\$|\bHKD\b/i, 'HKD'],
  [/₹|\bINR\b|\bRs\b/i, 'INR'],
  [/£|\bGBP\b/i, 'GBP'],
  [/€|\bEUR\b/i, 'EUR'],
  [/\bAED\b|د\.إ/i, 'AED'],
  [/CN\s?[¥￥]|\bCNY\b|\bRMB\b|元/i, 'CNY'],
  [/JP\s?[¥￥]|\bJPY\b|円/i, 'JPY'],
];
const DOLLAR_CURRENCIES = new Set(['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD']);

function readCurrency(text, marketCurrency) {
  for (const [mark, currency] of CURRENCY_MARKS) if (mark.test(text)) return currency;
  if (text.includes('$')) return DOLLAR_CURRENCIES.has(marketCurrency) ? marketCurrency : 'USD';
  if (/[¥￥]/.test(text)) return marketCurrency === 'CNY' || marketCurrency === 'JPY' ? marketCurrency : null;
  return marketCurrency;
}

function readNumber(digits, currency) {
  const compact = digits.replace(/[\s\u00a0\u202f'’]/g, '');
  const lastDot = compact.lastIndexOf('.');
  const lastComma = compact.lastIndexOf(',');

  let decimalMark = '';
  if (lastDot >= 0 && lastComma >= 0) {
    decimalMark = lastDot > lastComma ? '.' : ',';
  } else if (lastDot >= 0 || lastComma >= 0) {
    const mark = lastDot >= 0 ? '.' : ',';
    const groups = compact.split(mark);
    const threeAfter = groups.at(-1).length === 3;
    if (groups.length > 2) {
      decimalMark = ''; // 1.234.567
    } else if (!threeAfter || groups[0] === '0') {
      decimalMark = mark; // 12.5 or 0,125
    } else {
      // "1,234" is a thousand and something everywhere; "1.234" only where the
      // comma is the decimal mark.
      decimalMark = mark === '.' && currency !== 'EUR' ? '.' : '';
    }
  }

  const [whole, fraction = ''] = decimalMark ? splitLast(compact, decimalMark) : [compact];
  return Number.parseFloat(`${whole.replace(/[.,]/g, '')}.${fraction || '0'}`);
}

function splitLast(text, mark) {
  const at = text.lastIndexOf(mark);
  return [text.slice(0, at), text.slice(at + 1)];
}

/** Returns { amount, currency }, or null when there is no usable price. */
export function parsePrice(text, marketCurrency) {
  if (typeof text !== 'string') return null;
  if (/\/\s?mo\b|\/\s?month|per month|monthly/i.test(text)) return null; // an instalment, not a price
  const digits = text.match(/\d+(?:[\s\u00a0\u202f]\d{3}(?!\d))*(?:[.,'’]\d+)*/);
  if (!digits) return null;
  const currency = readCurrency(text, marketCurrency);
  if (!currency) return null;
  const amount = readNumber(digits[0], currency);
  return amount > 0 && amount < 1e8 ? { amount, currency } : null;
}

/** Rates are units of each currency per US dollar. */
export function toUsd({ amount, currency }, rates) {
  const rate = currency === 'USD' ? 1 : rates[currency];
  return rate > 0 ? amount / rate : null;
}
