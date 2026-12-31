import { readCache, writeCache } from '../cache.js';
import { config } from '../config.js';
import { APPROXIMATE_RATES } from '../../public/js/shared/money.js';

const CACHE_HOURS = 12;

/** Returns { rates, asOf }. `asOf` is null when only approximate rates are to be had. */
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
    const rates = Object.fromEntries(Object.entries(APPROXIMATE_RATES).map(([code, rate]) => [code, live[code] ?? rate]));
    const result = { rates, asOf: new Date().toISOString() };
    await writeCache('exchange-rates', result, CACHE_HOURS * 3600);
    return result;
  } catch (error) {
    console.error('[rates] using approximate exchange rates:', error.message);
    return { rates: APPROXIMATE_RATES, asOf: null };
  }
}
