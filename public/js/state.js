import { api } from './api.js';

/** Shared by every page: site settings, the signed-in user and the delivery country. */
export const state = { config: null, user: null, searches: null, country: 'US' };

// Private browsing can block storage. The site works without it.
export function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
export function recall(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function forget(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

/** Short lists kept in this browser only: recent searches and opened offers. */
export const HISTORY = { searches: 'pm-recent', offers: 'pm-opened' };
export const forgetHistory = () => Object.values(HISTORY).forEach(forget);
export function recallList(key) {
  try {
    const list = JSON.parse(recall(key));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
/** Puts an entry first, drops older ones that are the same, and keeps eight. */
export function rememberInList(key, entry, isSame = (other) => other === entry) {
  remember(key, JSON.stringify([entry, ...recallList(key).filter((other) => !isSame(other))].slice(0, 8)));
}

export const isKnownCountry = (code) => state.config.countries.some((country) => country.code === code);

export function setCountry(code) {
  state.country = code;
  remember('pm-country', code);
}

/** Re-reads who is signed in and what they have used, and tells the header. */
export async function refreshMe() {
  const { user, searches, country } = await api('/me');
  Object.assign(state, { user, searches });
  document.dispatchEvent(new Event('me-changed'));
  return country;
}

export async function loadState() {
  const [config, detectedCountry] = await Promise.all([api('/config'), refreshMe()]);
  state.config = config;
  const chosen = recall('pm-country');
  state.country = isKnownCountry(chosen) ? chosen : detectedCountry;
}
