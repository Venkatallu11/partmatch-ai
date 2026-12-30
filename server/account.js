import { requirePassword } from './auth.js';
import { cancelSubscription } from './billing.js';
import { query } from './db.js';

/** Everything stored about the signed-in user, for their own records. */
export async function exportAccount(ctx) {
  const id = [ctx.user.id];
  const [saved, prices, lists, lines, requests, searches] = await Promise.all([
    query('select id, query, country, watch, created_at from saved_parts where user_id = $1', id),
    query(
      `select p.saved_part_id, p.landed_usd, p.offer, p.checked_at from price_points p
       join saved_parts s on s.id = p.saved_part_id where s.user_id = $1`,
      id,
    ),
    query('select id, name, country, created_at from parts_lists where user_id = $1', id),
    query(
      `select n.list_id, n.part, n.quantity, n.result, n.priced_at from parts_list_lines n
       join parts_lists l on l.id = n.list_id where l.user_id = $1`,
      id,
    ),
    query(
      `select ref, name, email, company, phone, part, quantity, urgency, notes, country, status, created_at
       from leads where user_id = $1`,
      id,
    ),
    query('select query, country, created_at from search_log where user_id = $1', id),
  ]);
  const { name, email, company, plan, created_at } = ctx.user;
  return new Response(
    JSON.stringify(
      {
        account: { name, email, company, plan, created_at },
        saved_parts: saved,
        price_history: prices,
        parts_lists: lists,
        parts_list_lines: lines,
        quote_requests: requests,
        searches,
      },
      null,
      2,
    ),
    {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': 'attachment; filename="partmatch-account.json"',
        'cache-control': 'no-store',
      },
    },
  );
}

/** Stops billing first: if that fails, the account stays and the user sees an error. */
export async function deleteAccount(ctx) {
  await requirePassword(ctx, (await ctx.json()).currentPassword);
  await cancelSubscription(ctx.user);
  await query('delete from users where id = $1', [ctx.user.id]);
  return { ok: true };
}
