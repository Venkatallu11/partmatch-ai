import { HttpError } from './http.js';
import { DEFAULT_COUNTRY, isBuyerCountry } from '../public/js/shared/markets.js';

/** The visitor's country from Vercel's location header, if we serve it. */
export function detectCountry(request) {
  const code = request.headers.get('x-vercel-ip-country')?.toUpperCase();
  return isBuyerCountry(code) ? code : DEFAULT_COUNTRY;
}

/** A buyer country sent by the browser, or the detected one if none was sent. */
export function chosenCountry(value, detected) {
  if (value === undefined || value === null || value === '') return detected;
  if (typeof value !== 'string' || !isBuyerCountry(value)) {
    throw new HttpError(400, 'invalid', 'Choose a delivery country from the list.', { field: 'country' });
  }
  return value;
}
