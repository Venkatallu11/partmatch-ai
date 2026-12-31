import { csvName, listRows, toCsv } from '../public/js/shared/csv.js';
import { lineSearch } from '../public/js/shared/parts.js';
import { LIMIT_REACHED } from '../public/js/shared/plans.js';
import { lineResult } from '../public/js/shared/rank.js';
import { chosenCountry } from './countries.js';
import { one, query, transaction } from './db.js';
import { HttpError } from './http.js';
import { planFor } from './plans.js';
import { searchOffers } from './search/engine.js';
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

const describeLine = ({ id, part, description, quantity, result }) => ({
  id,
  part,
  description,
  query: lineSearch({ part, description }),
  quantity,
  result,
});

function readLines(body, plan) {
  if (!Array.isArray(body.lines) || body.lines.length === 0) {
    throw new HttpError(400, 'invalid', 'Add at least one part to the list.', { field: 'lines' });
  }
  if (body.lines.length > plan.linesPerList) {
    throw planLimit(LIMIT_REACHED.linesPerList(plan, body.lines.length));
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
  if (count >= plan.lists) throw planLimit(LIMIT_REACHED.lists(plan));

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

async function priceLine(ctx, list, line) {
  const found = await searchOffers({
    text: lineSearch(line),
    buyerCountry: list.country,
    quantity: line.quantity,
    who: ctx,
  });
  return one('update parts_list_lines set result = $2::jsonb, priced_at = now() where id = $1 returning *', [
    line.id,
    JSON.stringify(lineResult(found)),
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

export function csvResponse(rows, name) {
  return new Response(toCsv(rows), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${csvName(name)}"`,
      'cache-control': 'no-store',
    },
  });
}

export async function exportList(ctx) {
  if (!planFor(ctx.user).csvExport) throw planLimit('CSV export is part of the Pro plan.');
  const list = await ownList(ctx);
  const lines = await query('select * from parts_list_lines where list_id = $1 order by position', [list.id]);
  return csvResponse(listRows(lines), list.name);
}
