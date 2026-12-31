import { config } from './config.js';
import { chosenCountry } from './countries.js';
import { one, query } from './db.js';
import { sendEmail } from './email.js';
import { HttpError } from './http.js';
import { offerSnapshot } from './lists.js';
import { planFor } from './plans.js';
import { buyerCurrency, searchOffers } from './search/engine.js';
import { exchangeRates } from './search/rates.js';
import { textField, uuidParam } from './validate.js';

const DAYS_BETWEEN_CHECKS = 7;
const NOTIFY_DROP = 0.05; // tell people about drops of 5% or more

/** Both branches count, so the cheapest route to the same part is tracked. */
function cheapestOffer({ best, alternative }) {
  return [best, alternative].filter(Boolean).sort((a, b) => a.landed.total - b.landed.total)[0] ?? null;
}

async function recordPrice(savedPartId, found) {
  const offer = cheapestOffer(found);
  if (offer) {
    await query('insert into price_points (saved_part_id, landed_usd, offer) values ($1, $2, $3::jsonb)', [
      savedPartId,
      offer.landed.total,
      JSON.stringify(offerSnapshot(offer)),
    ]);
  }
  await query('update saved_parts set last_checked_at = now() where id = $1', [savedPartId]);
  return offer;
}

export async function listSaved(ctx) {
  const parts = await query('select * from saved_parts where user_id = $1 order by created_at desc', [ctx.user.id]);
  const points = await query(
    `select p.saved_part_id, p.landed_usd, p.offer, p.checked_at
     from price_points p join saved_parts s on s.id = p.saved_part_id
     where s.user_id = $1 order by p.checked_at`,
    [ctx.user.id],
  );
  const exchange = await exchangeRates();
  return {
    parts: parts.map((part) => {
      const history = points.filter((point) => point.saved_part_id === part.id);
      return {
        id: part.id,
        query: part.query,
        country: part.country,
        currency: buyerCurrency(part.country, exchange),
        watch: part.watch,
        lastCheckedAt: part.last_checked_at,
        offer: history.at(-1)?.offer ?? null,
        history: history.map((point) => ({ at: point.checked_at, usd: point.landed_usd })),
      };
    }),
    alertsByEmail: config.canEmail(ctx.user.email),
  };
}

/** Saves a search the user has just run, with today's best price as the start of its history. */
export async function savePart(ctx) {
  const body = await ctx.json();
  const text = textField(body, 'query', { label: 'Part', min: 2, max: 200 });
  const country = chosenCountry(body.country, ctx.country);
  const plan = planFor(ctx.user);

  const { count } = await one('select count(*)::int as count from saved_parts where user_id = $1', [ctx.user.id]);
  const existing = await one('select id from saved_parts where user_id = $1 and query = $2 and country = $3', [
    ctx.user.id,
    text,
    country,
  ]);
  if (existing) return { id: existing.id };
  if (count >= plan.savedParts) {
    throw new HttpError(402, 'plan_limit', `Your plan includes ${plan.savedParts} saved parts. Remove one or upgrade.`, {
      signedIn: true,
    });
  }

  const found = await searchOffers({ text, buyerCountry: country, who: ctx });
  const saved = await one(
    `insert into saved_parts (user_id, query, country) values ($1, $2, $3)
     on conflict (user_id, query, country) do update set query = excluded.query returning id`,
    [ctx.user.id, text, country],
  );
  await recordPrice(saved.id, found);
  return ctx.respond({ id: saved.id }, { status: 201 });
}

async function ownSaved(ctx) {
  const part = await one('select * from saved_parts where id = $1 and user_id = $2', [
    uuidParam(ctx.params.id),
    ctx.user.id,
  ]);
  if (!part) throw new HttpError(404, 'not_found', 'This saved part does not exist.');
  return part;
}

export async function setWatch(ctx) {
  const part = await ownSaved(ctx);
  const watch = (await ctx.json()).watch === true;
  if (watch && !part.watch) {
    const { priceWatches } = planFor(ctx.user);
    const { count } = await one('select count(*)::int as count from saved_parts where user_id = $1 and watch', [
      ctx.user.id,
    ]);
    if (count >= priceWatches) {
      throw new HttpError(
        402,
        'plan_limit',
        priceWatches ? `Your plan includes ${priceWatches} price watches.` : 'Price watch is part of the Pro plan.',
        { signedIn: true },
      );
    }
  }
  await query('update saved_parts set watch = $2 where id = $1', [part.id, watch]);
  return { ok: true };
}

export async function deleteSaved(ctx) {
  const part = await ownSaved(ctx);
  await query('delete from saved_parts where id = $1', [part.id]);
  return { ok: true };
}

/** Searches again now, at the cost of one search unless results are still fresh. */
export async function recheckSaved(ctx) {
  const part = await ownSaved(ctx);
  await recordPrice(part.id, await searchOffers({ text: part.query, buyerCountry: part.country, who: ctx }));
  return { ok: true };
}

const usd = (amount) => `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function checkWatch(watch, baseUrl) {
  const previous = await one(
    'select landed_usd from price_points where saved_part_id = $1 order by checked_at desc limit 1',
    [watch.id],
  );
  const offer = await recordPrice(watch.id, await searchOffers({ text: watch.query, buyerCountry: watch.country }));
  if (!offer || !previous || offer.landed.total > previous.landed_usd * (1 - NOTIFY_DROP)) return false;
  return sendEmail({
    to: watch.email,
    subject: `Price drop: ${watch.query}`,
    paragraphs: [
      `The best landed cost we found for ${watch.query} is now ${usd(offer.landed.total)}, down from ${usd(previous.landed_usd)}.`,
      'Landed cost is an estimate. Check the price and the fit with the seller before you order. You can turn this alert off on your Saved parts page.',
    ],
    rows: [
      ['Offer', offer.title],
      ['Seller', offer.seller],
      ['Ships from', offer.shipsFrom],
    ],
    button: { label: 'See saved parts', url: `${baseUrl}/saved` },
  });
}

/**
 * Daily job: re-checks watched parts that are due, oldest first, and stops
 * before the function's time limit. Whatever is left is picked up tomorrow.
 */
export async function runPriceWatch(ctx) {
  if (!config.cronSecret || ctx.request.headers.get('authorization') !== `Bearer ${config.cronSecret}`) {
    throw new HttpError(401, 'unauthorized', 'Not allowed.');
  }
  const stopAt = Date.now() + 40_000;
  const rows = await query(
    `select s.id, s.query, s.country, s.last_checked_at, u.email, u.plan, u.email_verified_at,
            row_number() over (partition by s.user_id order by s.created_at)::int as position
     from saved_parts s join users u on u.id = s.user_id where s.watch`,
  );
  const dueBefore = Date.now() - DAYS_BETWEEN_CHECKS * 86_400_000;
  const due = rows
    // After a downgrade, only as many watches as the plan allows keep running.
    .filter((row) => row.position <= planFor(row).priceWatches)
    .filter((row) => !row.last_checked_at || new Date(row.last_checked_at).getTime() < dueBefore)
    .sort((a, b) => new Date(a.last_checked_at ?? 0) - new Date(b.last_checked_at ?? 0));

  const totals = { due: due.length, checked: 0, alerts: 0, failed: 0 };
  const worker = async () => {
    while (due.length && Date.now() < stopAt) {
      const watch = due.shift();
      try {
        if (await checkWatch(watch, ctx.baseUrl)) totals.alerts++;
        totals.checked++;
      } catch (error) {
        totals.failed++;
        console.error(`[price-watch] ${watch.id}:`, error.message);
        if (error instanceof HttpError && error.code === 'busy') due.length = 0;
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return totals;
}
