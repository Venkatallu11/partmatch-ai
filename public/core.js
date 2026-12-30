import { catalog } from "./catalog.js";
export function findParts(query, seal = "", clearance = "") {
  const key = query
    .toLowerCase()
    .replace(/\b(nsk|mm|bearings?|ball|deep|groove|single|row)\b/g, "")
    .replace(/mm\b/g, "")
    .replace(/[\s-]/g, "")
    .replace(/×/g, "x");
  const dimensions = key.split("x");
  return catalog
    .filter((p) => {
      if ((seal && p.seal !== seal) || (clearance && p.clearance !== clearance))
        return false;
      if (!key) return true;
      if (dimensions.length === 3)
        return dimensions.every(
          (v, i) => Number(v) === [p.bore, p.od, p.width][i],
        );
      return p.id.toLowerCase().startsWith(key);
    })
    .sort(
      (a, b) =>
        Number(b.id.toLowerCase() === key) - Number(a.id.toLowerCase() === key),
    );
}
export function csv(rows) {
  return rows
    .map((row) =>
      row
        .map((value) => {
          let s = String(value);
          if (/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s;
          return '"' + s.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n");
}
export function quote(items, notes) {
  return [
    "Request for quotation",
    "",
    "Please quote the following lines separately.",
    ...items.map(
      (x, i) =>
        i +
        1 +
        ". " +
        x.id +
        " — Qty " +
        x.qty +
        (x.link ? "\n   " + x.link : ""),
    ),
    "",
    notes.trim(),
    "Please include manufacturer, full part number, condition, unit price and currency, stock, lead time, freight, taxes and quote validity.",
    "Identify any substitutions separately and attach manufacturer documentation. No substitution is approved by this request.",
  ].join("\n");
}
export function amount(qty, unit, freight, duty, tax) {
  const fields = [unit, freight, duty, tax];
  if (
    !/^[1-9]\d{0,5}$/.test(qty) ||
    !fields.every((v) => /^\d{1,8}(\.\d{1,2})?$/.test(v)) ||
    Number(unit) <= 0
  )
    return null;
  const [u, f, d, t] = fields.map((x) => Math.round(Number(x) * 100));
  const total = u * Number(qty) + f + d + t;
  return Number.isSafeInteger(total) ? total / 100 : null;
}

// Accept two columns copied from a spreadsheet. Validate the entire batch before saving.
export function importLines(input, existing) {
  const lines = input.trim().split(/\r?\n/);
  if (!input.trim() || lines.length > 200)
    throw Error("Paste between 1 and 200 rows.");
  const result = existing.map((row) => ({ ...row }));
  for (const [index, line] of lines.entries()) {
    const cells = line.split("\t").map((x) => x.trim());
    const [id, count] = cells;
    if (
      cells.length !== 2 ||
      !id ||
      id.length > 100 ||
      !/^[1-9]\d{0,5}$/.test(count)
    )
      throw Error(
        "Row " +
          (index + 1) +
          " needs a part (up to 100 characters) and a whole quantity from 1 to 999999.",
      );
    const part = catalog.find((p) => "NSK " + p.id === id.toUpperCase());
    const url = part?.url || "";
    const match = result.find((x) => x.id === id && x.link === url);
    if (match) {
      match.qty += Number(count);
      if (match.qty > 999999)
        throw Error(
          "Combined quantity is too large on row " + (index + 1) + ".",
        );
    } else result.push({ id, qty: Number(count), link: url });
  }
  return result;
}
