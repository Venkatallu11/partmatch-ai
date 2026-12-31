import { chosenCountry } from './countries.js';
import { one, query, transaction } from './db.js';
import { HttpError } from './http.js';
import { planFor } from './plans.js';
import { searchOffers } from './search/engine.js';
import { analysePart } from './search/parts.js';
import { quantityField, textField, uuidParam } from './validate.js';

// Lines are priced a few at a time so one request always finishes quickly.
// The browser keeps asking until every line is done.
const LINES_PER_REQUEST = 3;

const planLimit = (message) => new HttpError(402, 'plan_limit', message, { signedIn: true });

async function ownList(ctx) {
  const list = await one('select * from parts_lists where id = $1 and user_id = $2', [
    uuidParam(ctx.params.id),
    ctx.user.id,
  ]);
  if (!list) throw new HttpError(404, 'not_found', 'This parts list does not exist.');
  return list;
}

/**
 * What to search for on a line. A part number alone is often ambiguous, so the
 * maker is added when the description names one. "for" introduces the machine a
 * part goes into, which is not its maker.
 */
function searchText({ part, description }) {
  if (!description || analysePart(part).brandTyped) return part;
  const { brand, brandTyped } = analysePart(description.replace(/\bfor\b.*/i, ''));
  return brandTyped ? `${brand} ${part}` : part;
}

const describeLine = ({ id, part, description, quantity, result }) => ({
  id,
  part,
  description,
  query: searchText({ part, description }),
  quantity,
  result,
});

function readLines(body, plan) {
  if (!Array.isArray(body.lines) || body.lines.length === 0) {
    throw new HttpError(400, 'invalid', 'Add at least one part to the list.', { field: 'lines' });
  }
  if (body.lines.length > plan.linesPerList) {
    throw planLimit(`Your plan allows ${plan.linesPerList} lines per list. This one has ${body.lines.length}.`);
  }
  return body.lines.map((line, index) => {
    if (!line || typeof line !== 'object') throw new HttpError(400, 'invalid', `Line ${index + 1} is not valid.`);
    const part = textField(line, 'part', { label: `Part on line ${index + 1}`, min: 2, max: 200 });
    const description = textField(line, 'description', { label: `Description on line ${index + 1}`, max: 300 }) || null;
    return { part, description, quantity: quantityField(line, { label: `Quantity on line ${index + 1}` }) };
  });
}

export async function createList(ctx) {
  const body = await ctx.json(200_000);
  const plan = planFor(ctx.user);
  const name = textField(body, 'name', { label: 'List name', max: 120 }) || 'Untitled list';
  const country = chosenCountry(body.country, ctx.country);
  const lines = readLines(body, plan);

  const { count } = await one('select count(*)::int as count from parts_lists where user_id = $1', [ctx.user.id]);
  if (count >= plan.lists) {
    throw planLimit(
      plan.lists === 1
        ? 'Your plan includes one parts list. Delete it or upgrade to add another.'
        : `Your plan includes ${plan.lists} parts lists. Delete one to add another.`,
    );
  }

  const id = await transaction(async (run) => {
    const [list] = await run('insert into parts_lists (user_id, name, country) values ($1, $2, $3) returning id', [
      ctx.user.id,
      name,
      country,
    ]);
    await run(
      `insert into parts_list_lines (list_id, position, part, description, quantity)
       select $1::uuid, line.position, line.part, line.description, line.quantity
       from jsonb_to_recordset($2::jsonb) as line(position int, part text, description text, quantity int)`,
      [list.id, JSON.stringify(lines.map((line, position) => ({ ...line, position })))],
    );
    return list.id;
  });
  return ctx.respond({ id }, { status: 201 });
}

export async function listLists(ctx) {
  const rows = await query(
    `select l.id, l.name, l.country, l.created_at,
            count(n.id)::int as lines, count(n.priced_at)::int as priced
     from parts_lists l left join parts_list_lines n on n.list_id = l.id
     where l.user_id = $1 group by l.id order by l.created_at desc`,
    [ctx.user.id],
  );
  return {
    lists: rows.map(({ created_at, ...row }) => ({ ...row, createdAt: created_at })),
  };
}

export async function getList(ctx) {
  const list = await ownList(ctx);
  const lines = await query('select * from parts_list_lines where list_id = $1 order by position', [list.id]);
  return {
    id: list.id,
    name: list.name,
    country: list.country,
    createdAt: list.created_at,
    lines: lines.map(describeLine),
  };
}

export async function deleteList(ctx) {
  const list = await ownList(ctx);
  await query('delete from parts_lists where id = $1', [list.id]);
  return { ok: true };
}

/** The parts of an offer worth keeping once the search result is gone. */
export function offerSnapshot(offer) {
  return (
    offer && {
      title: offer.title,
      seller: offer.seller,
      link: offer.link,
      shipsFrom: offer.shipsFrom,
      match: offer.match,
      price: offer.price,
      days: offer.days,
      landed: offer.landed,
    }
  );
}

async function priceLine(ctx, list, line) {
  const found = await searchOffers({
    text: searchText(line),
    buyerCountry: list.country,
    quantity: line.quantity,
    who: ctx,
  });
  const result = {
    best: offerSnapshot(found.best),
    alternative: offerSnapshot(found.alternative),
    offers: found.offers.length,
    currency: found.currency,
    demo: found.demo,
  };
  return one('update parts_list_lines set result = $2::jsonb, priced_at = now() where id = $1 returning *', [
    line.id,
    JSON.stringify(result),
  ]);
}

/** Prices the next few lines that have no price yet. */
export async function priceNextLines(ctx) {
  const list = await ownList(ctx);
  const lines = await query(
    'select * from parts_list_lines where list_id = $1 and priced_at is null order by position limit $2::int',
    [list.id, LINES_PER_REQUEST],
  );
  const outcomes = await Promise.allSettled(lines.map((line) => priceLine(ctx, list, line)));
  const priced = outcomes.filter(({ status }) => status === 'fulfilled').map(({ value }) => describeLine(value));
  const failure = outcomes.find(({ status }) => status === 'rejected')?.reason;
  // Return what worked. Report the error only when nothing did, so progress is
  // never lost and the browser knows to stop.
  if (failure && !priced.length) throw failure;
  const { remaining } = await one(
    'select count(*)::int as remaining from parts_list_lines where list_id = $1 and priced_at is null',
    [list.id],
  );
  return { lines: priced, remaining };
}

/** Clears prices so the whole list can be priced again. */
export async function resetPrices(ctx) {
  const list = await ownList(ctx);
  await query('update parts_list_lines set result = null, priced_at = null where list_id = $1', [list.id]);
  return { ok: true };
}

/** Quotes a CSV cell, and stops spreadsheets from running it as a formula. */
export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (rows) => `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

export function csvResponse(rows, filename) {
  return new Response(toCsv(rows), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename.replace(/[^\w.-]+/g, '-')}"`,
      'cache-control': 'no-store',
    },
  });
}

export async function exportList(ctx) {
  if (!planFor(ctx.user).csvExport) throw planLimit('CSV export is part of the Pro plan.');
  const list = await ownList(ctx);
  const lines = await query('select * from parts_list_lines where list_id = $1 order by position', [list.id]);

  const columns = (offer) =>
    offer
      ? [offer.title, offer.seller, offer.shipsFrom, offer.price.amount, offer.price.currency, offer.landed.total, offer.link]
      : Array(7).fill('');
  const headings = (label) =>
    ['offer', 'seller', 'ships from', 'unit price', 'currency', 'landed cost for the quantity (USD)', 'link'].map(
      (name) => `${label} ${name}`,
    );

  return csvResponse(
    [
      ['Line', 'Part', 'Description', 'Quantity', ...headings('Best match'), ...headings('Alternative')],
      ...lines.map((line) => [
        line.position + 1,
        line.part,
        line.description,
        line.quantity,
        ...columns(line.result?.best),
        ...columns(line.result?.alternative),
      ]),
    ],
    `${list.name}.csv`,
  );
}
