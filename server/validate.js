import { HttpError } from './http.js';

const invalid = (field, message) => new HttpError(400, 'invalid', message, { field });

/** Cleans a single- or multi-line text field and enforces its length. */
export function textField(body, field, { label, max, min = 0, multiline = false }) {
  const raw = body[field] ?? '';
  if (typeof raw !== 'string' && typeof raw !== 'number') throw invalid(field, `${label} is not valid.`);
  let value = String(raw).normalize('NFC');
  value = multiline
    ? value.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '')
    : value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ');
  value = value.trim();
  if (!value && min > 0) throw invalid(field, `${label} is required.`);
  if (value.length < min) throw invalid(field, `${label} must be at least ${min} characters.`);
  if (value.length > max) throw invalid(field, `${label} must be ${max} characters or fewer.`);
  return value;
}

export function emailField(body, field = 'email') {
  const value = textField(body, field, { label: 'Email', max: 254, min: 1 }).toLowerCase();
  if (!/^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]{2,}$/.test(value)) {
    throw invalid(field, 'Enter a valid email address.');
  }
  return value;
}

/** A whole number of units. Leaving it out means one. */
export function quantityField(body, { field = 'quantity', label = 'Quantity' } = {}) {
  const value = Number(body[field] ?? 1);
  if (!Number.isInteger(value) || value < 1 || value > 1_000_000) {
    throw invalid(field, `${label} must be a whole number of 1 or more.`);
  }
  return value;
}

export function choiceField(body, field, choices, { label }) {
  if (!choices.includes(body[field])) throw invalid(field, `${label} is not valid.`);
  return body[field];
}

export function uuidParam(value) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(404, 'not_found', 'Not found.');
  }
  return value;
}
