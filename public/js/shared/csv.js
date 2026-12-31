import { URGENCIES } from './quotes.js';

/** Quotes a CSV cell, and stops spreadsheets from running it as a formula. */
export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (rows) => `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

export const csvName = (name) => `${name.replace(/[^\w.-]+/g, '-')}.csv`;

/** A priced parts list, one row per line in the order it was entered. */
export function listRows(lines) {
  const columns = (offer) =>
    offer
      ? [offer.title, offer.seller, offer.shipsFrom, offer.price.amount, offer.price.currency, Math.round(offer.landed.total * 100) / 100, offer.link]
      : Array(7).fill('');
  const headings = (label) =>
    ['offer', 'seller', 'ships from', 'unit price', 'currency', 'landed cost for the quantity (USD)', 'link'].map(
      (name) => `${label} ${name}`,
    );
  return [
    ['Line', 'Part', 'Description', 'Quantity', ...headings('Best match'), ...headings('Alternative')],
    ...lines.map(({ part, description, quantity, result }, index) => [
      index + 1,
      part,
      description,
      quantity,
      ...columns(result?.best),
      ...columns(result?.alternative),
    ]),
  ];
}

export const leadRows = (leads) => [
  ['Reference', 'Date', 'Status', 'Part', 'Quantity', 'Urgency', 'Deliver to', 'Name', 'Company', 'Email', 'Phone', 'Notes', 'Internal note'],
  ...leads.map((lead) => [
    lead.ref,
    new Date(lead.createdAt).toISOString().slice(0, 10),
    lead.status,
    lead.part,
    lead.quantity,
    URGENCIES[lead.urgency],
    lead.country,
    lead.name,
    lead.company,
    lead.email,
    lead.phone,
    lead.notes,
    lead.internalNote,
  ]),
];
