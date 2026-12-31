import { readCache, writeCache } from '../cache.js';
import { config } from '../config.js';

// Used only when the rate service cannot be reached. Results are then marked
// as using approximate rates.
const FALLBACK = {
  USD: 1, INR: 83.5, CNY: 7.25, GBP: 0.787, EUR: 0.918, AED: 3.67, JPY: 149.5, AUD: 1.545,
  CAD: 1.36, SGD: 1.34, ZAR: 18.6, BRL: 4.97, MXN: 17.2, SAR: 3.75, MYR: 4.72, THB: 36.1,
  IDR: 15900, NGN: 1580, KES: 130.5, EGP: 48.9, NZD: 1.65, PHP: 56, PLN: 3.95, SEK: 10.5,
  DKK: 6.85, HKD: 7.8,
};
const CACHE_HOURS = 12;

/** Returns { rates, asOf }. `asOf` is null when fallback rates are in use. */
export async function exchangeRates() {
  const cached = await readCache('exchange-rates');
  if (cached) return cached;

  const url = config.exchangeRateKey
    ? `https://v6.exchangerate-api.com/v6/${config.exchangeRateKey}/latest/USD`
    : 'https://open.er-api.com/v6/latest/USD';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const live = data.conversion_rates ?? data.rates;
    if (data.result !== 'success' || !(live?.EUR > 0)) throw new Error('unexpected response');
    const rates = Object.fromEntries(Object.keys(FALLBACK).map((code) => [code, live[code] ?? FALLBACK[code]]));
    const result = { rates, asOf: new Date().toISOString() };
    await writeCache('exchange-rates', result, CACHE_HOURS * 3600);
    return result;
  } catch (error) {
    console.error('[rates] using fallback exchange rates:', error.message);
    return { rates: FALLBACK, asOf: null };
  }
}
