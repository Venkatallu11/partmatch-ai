// Reads parts lists the way people keep them: copied from Excel, exported as
// CSV, or typed one per line with the quantity before or after the part.

const MAX_PART_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 300;
const MAX_QUANTITY = 1_000_000;

const HEADINGS = {
  quantity: /^(order |total )?(qty|quantity|menge|cantidad|quantit[eé]|pcs|pieces|units?|count|no off)( (required|reqd?|needed|ordered))?$/,
  number:
    /^((oem|mfr|mfg|manufacturer|vendor|supplier|item|parts?|material|article|catalog(ue)?|model|product|stock)( part)? )?(number|no|nr|num|code)$|^(mpn|sku|pn|p n|article|model|ref|reference)$/,
  brand: /^(brand|make|maker|manufacturer|mfr|mfg|oem)( name)?$/,
  description: /^((item|part|material|product) )?(description|desc|name|details?)$|^(parts?|item|material|product|spares?)$/,
};

const tidy = (text) => text.replace(/\s+/g, ' ').trim();
const heading = (cell) => cell.toLowerCase().replace(/[^a-z0-9é]+/g, ' ').trim();

/** Splits delimited text into rows of cells. Quoted cells may contain the delimiter and line breaks. */
function readCells(text, delimiter) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    rows.at(-1).push(tidy(cell));
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') cell += text[++i];
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.trim() === '') quoted = true;
    else if (char === delimiter) endCell();
    else if (char === '\n') {
      endCell();
      rows.push([]);
    } else cell += char;
  }
  endCell();
  return rows.filter((row) => row.some(Boolean));
}

/** Reads "4", "4.0", "1,200" and "4 pcs". Returns null for anything else. */
function readQuantity(text) {
  const match = /^(\d{1,3}(?:[, ]\d{3})+|\d+)(?:[.,]0+)?\s*(?:pcs?|pieces|ea|off|nos?|units?|sets?)?\.?$/i.exec(text);
  const value = match ? Number(match[1].replace(/[, ]/g, '')) : NaN;
  return value >= 1 && value <= MAX_QUANTITY ? value : null;
}

/** Matches a heading row to what each column holds: { quantity: 3, number: 1 }. Null if it is not one. */
function findHeadings(row, columns = [...row.keys()]) {
  if (row.some((cell) => /^\d+$/.test(cell))) return null;
  const found = {};
  for (const column of columns) {
    const name = Object.keys(HEADINGS).find((key) => found[key] === undefined && HEADINGS[key].test(heading(row[column] ?? '')));
    if (name) found[name] = column;
  }
  return Object.keys(found).length ? found : null;
}

function readTable(rows) {
  const headings = findHeadings(rows[0]);
  const body = headings ? rows.slice(1) : rows;
  const cells = (column) => body.map((row) => row[column] ?? '');

  let columns = [...Array(Math.max(...rows.map((row) => row.length))).keys()];
  const isNumbered = body.length > 1 && cells(0).every((cell, index) => cell === String(index + 1));
  if (isNumbered && headings?.quantity !== 0) columns = columns.slice(1);

  const named = (headings && findHeadings(rows[0], columns)) ?? {};
  const looksLikeQuantity = (column) => cells(column).some(Boolean) && cells(column).every((cell) => !cell || readQuantity(cell));
  const quantityColumn = named.quantity ?? (columns.length > 1 ? columns.findLast(looksLikeQuantity) : undefined);
  const otherColumns = columns.filter((column) => column !== quantityColumn);

  return body.map((row) => {
    const join = (...from) => from.map((column) => row[column]).filter(Boolean).join(' ');
    // The maker and part number make the best search. Then the description, then whatever there is.
    const best = row[named.number] ? named.number : named.description;
    const part = row[best] ? join(named.brand, best) : join(...otherColumns);
    const description = best === named.number ? (row[named.description] ?? '') : '';
    const typed = row[quantityColumn] ?? '';
    return { part, description, quantity: readQuantity(typed) ?? 1, unclear: Boolean(typed) && readQuantity(typed) === null };
  });
}

// "M8 x 40", "25 x 52 x 15" and "80mm x 5" are sizes. "SKF 6205 x 2" is a quantity.
const ENDS_IN_A_SIZE = /(?:^|[\s,x×*])(?:M\d+(?:[.,]\d+)?|\d{1,3}(?:[.,]\d+)?|[\d.,/]+(?:mm|cm|m|in|inch|"|”))$/i;
const ENDS_IN_A_DECIMAL = /(?:^|\D)\d{1,3},\d{1,2}$/;

const UNIT = '(?:pcs?|pieces|off|ea|nos|units?|sets?)';
const LINE_PATTERNS = [
  { pattern: new RegExp(`^(\\d{1,6})\\s*(?:x|×|${UNIT}\\.?)\\s+(.+)$`, 'i'), quantity: 1, part: 2 },
  { pattern: /^(.+?)[\s,;:(-]+(?:qty|quantity)[\s.:=]*(\d{1,6})\)?$/i, quantity: 2, part: 1 },
  { pattern: new RegExp(`^(.+?)[\\s,;:(-]+(\\d{1,6})\\s*${UNIT}\\.?\\)?$`, 'i'), quantity: 2, part: 1 },
  { pattern: /^(.+?)[\s,;(]+[x×]\s*(\d{1,6})\)?$/i, quantity: 2, part: 1, unless: (part) => ENDS_IN_A_SIZE.test(part) },
  { pattern: /^(.+?)\s*[,;]\s*(\d{1,6})$/, quantity: 2, part: 1, unless: (_, line) => ENDS_IN_A_DECIMAL.test(line) },
];

function readLine(raw) {
  const line = tidy(raw).replace(/^(?:[-•*·]|\d{1,3}[.)])\s+/, '');
  for (const { pattern, quantity, part, unless } of LINE_PATTERNS) {
    const match = pattern.exec(line);
    if (!match || unless?.(match[part], line)) continue;
    const amount = readQuantity(match[quantity]);
    if (amount) return { part: tidy(match[part]), description: '', quantity: amount, unclear: false };
  }
  return { part: line, description: '', quantity: 1, unclear: false };
}

/** Commas often belong to a description, so a CSV has to look like a table. */
function findDelimiter(text) {
  if (text.includes('\t')) return '\t';
  return [';', ','].find((delimiter) => {
    const rows = readCells(text, delimiter);
    if (rows.length < 2 || rows[0].length < 2) return false;
    if (findHeadings(rows[0])) return true;
    const even = rows.every((row) => row.length === rows[0].length);
    return even && [0, rows[0].length - 1].some((index) => rows.every((row) => readQuantity(row[index])));
  });
}

/**
 * Returns { lines: [{ part, description, quantity, unclear }], skipped }.
 * `unclear` marks a quantity that could not be read, and `skipped` counts rows
 * without a part.
 */
export function parsePartsList(input) {
  const text = input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  if (!text.trim()) return { lines: [], skipped: 0 };
  const delimiter = findDelimiter(text);
  const rows = delimiter
    ? readTable(readCells(text, delimiter))
    : text.split('\n').filter((line) => line.trim()).map(readLine);
  const lines = rows
    .map((row) => ({
      ...row,
      part: row.part.slice(0, MAX_PART_LENGTH).trim(),
      description: row.description.slice(0, MAX_DESCRIPTION_LENGTH).trim(),
    }))
    .filter(({ part }) => part.length >= 2);
  return { lines, skipped: rows.length - lines.length };
}
