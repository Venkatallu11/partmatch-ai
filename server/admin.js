import { readCache } from './cache.js';
import { config } from './config.js';
import { one, query } from './db.js';
import { HttpError } from './http.js';
import { LEAD_STATUSES, URGENCIES } from './leads.js';
import { currentDay, currentMonth, used } from './limits.js';
import { csvResponse } from './lists.js';
import { isAdmin, planFor } from './plans.js';
import { choiceField, textField, uuidParam } from './validate.js';

export async function overview() {
  const [totals, openLeads, plans, days, topSearches, noResults, markets] = await Promise.all([
    one(`select
      (select count(*)::int from users) as users,
      (select count(*)::int from users where created_at > now() - interval '30 days') as new_users,
      (select count(*)::int from users where subscription_status in ('active', 'trialing', 'past_due')) as subscribers,
      (select count(*)::int from leads where created_at > now() - interval '30 days') as new_leads,
      (select count(*)::int from search_log where created_at > now() - interval '30 days') as searches,
      (select coalesce(sum(upstream_calls), 0)::int from search_log where created_at > now() - interval '30 days') as calls`),
    one(`select count(*)::int as count from leads where status = 'new'`),
    query(`select plan, count(*)::int as count from users group by plan`),
    query(`select to_char(day, 'YYYY-MM-DD') as day, count(s.id)::int as searches
           from generate_series(current_date - 29, current_date, interval '1 day') as day
           left join search_log s on s.created_at >= day and s.created_at < day + interval '1 day'
           group by day order by day`),
    query(`select lower(query) as query, count(*)::int as count from search_log
           where created_at > now() - interval '30 days' group by lower(query) order by count desc, query limit 15`),
    query(`select lower(query) as query, count(*)::int as count from search_log
           where created_at > now() - interval '30 days' and offers = 0
           group by lower(query) order by count desc, query limit 15`),
    query(`select m.key as market, count(*)::int as searches,
                  sum((m.value->>'offers')::int)::int as offers,
                  count(*) filter (where (m.value->>'failed')::boolean)::int as failures
           from search_log s, jsonb_each(s.markets) m
           where s.created_at > now() - interval '30 days' and s.upstream_calls > 0
           group by m.key order by offers desc`),
  ]);
  return {
    totals: { ...totals, open_leads: openLeads.count },
    plans,
    days,
    topSearches,
    noResults,
    markets,
    spending: { callsToday: await used('upstream', currentDay()), dailyLimit: config.dailyCallLimit },
  };
}

/** What is configured, by name only. Values never leave the server. */
export async function setupStatus() {
  const [googleError, ebayError, rates] = await Promise.all([
    readCache('provider-error:google'),
    readCache('provider-error:ebay'),
    readCache('exchange-rates'),
  ]);
  return {
    demo: config.demoMode,
    checks: [
      {
        name: 'Google Shopping search',
        ready: Boolean(config.serperKey),
        needs: ['SERPER_API_KEY'],
        lastError: googleError,
      },
      {
        name: 'eBay search',
        ready: config.ebayReady,
        needs: ['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET'],
        lastError: ebayError,
      },
      {
        name: 'eBay account-deletion endpoint',
        ready: Boolean(config.ebayVerificationToken),
        needs: ['EBAY_VERIFICATION_TOKEN'],
      },
      {
        name: 'Photo identification',
        ready: config.identifyReady,
        needs: ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL'],
      },
      {
        name: 'Email',
        ready: config.emailReady,
        needs: ['RESEND_API_KEY', 'EMAIL_FROM'],
        note:
          config.resendKey && config.emailTestSender
            ? 'Only reaches you. To email customers, verify your own domain at Resend and change EMAIL_FROM.'
            : null,
      },
      {
        name: 'Paid plans',
        ready: config.billingReady,
        needs: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_PRO', 'STRIPE_PRICE_BUSINESS'],
      },
      { name: 'Price watch', ready: Boolean(config.cronSecret), needs: ['CRON_SECRET'] },
      { name: 'Site address', ready: Boolean(process.env.APP_URL), needs: ['APP_URL'] },
      { name: 'Contact address', ready: Boolean(config.contactEmail), needs: ['CONTACT_EMAIL'] },
    ],
    ratesAsOf: rates?.asOf ?? null,
  };
}

const LEAD_SELECT = `
  select l.*, p.name as list_name,
    (select jsonb_agg(jsonb_build_object('part', n.part, 'description', n.description, 'quantity', n.quantity) order by n.position)
     from parts_list_lines n where n.list_id = l.list_id) as list_lines
  from leads l left join parts_lists p on p.id = l.list_id`;

export async function adminLeads() {
  const leads = await query(`${LEAD_SELECT} order by l.created_at desc limit 500`);
  return {
    statuses: LEAD_STATUSES,
    leads: leads.map((lead) => ({
      id: lead.id,
      ref: lead.ref,
      name: lead.name,
      email: lead.email,
      company: lead.company,
      phone: lead.phone,
      part: lead.part,
      quantity: lead.quantity,
      urgency: lead.urgency,
      urgencyLabel: URGENCIES[lead.urgency],
      notes: lead.notes,
      country: lead.country,
      status: lead.status,
      internalNote: lead.internal_note,
      createdAt: lead.created_at,
      list: lead.list_name ? { name: lead.list_name, lines: lead.list_lines ?? [] } : null,
    })),
  };
}

export async function updateLead(ctx) {
  const body = await ctx.json(20_000);
  const status = choiceField(body, 'status', LEAD_STATUSES, { label: 'Status' });
  const note = textField(body, 'internalNote', { label: 'Note', max: 5000, multiline: true });
  const row = await one(
    'update leads set status = $2, internal_note = $3, updated_at = now() where id = $1 returning id',
    [uuidParam(ctx.params.id), status, note || null],
  );
  if (!row) throw new HttpError(404, 'not_found', 'This request does not exist.');
  return { ok: true };
}

export async function exportLeads() {
  const leads = await query('select * from leads order by created_at desc');
  return csvResponse(
    [
      ['Reference', 'Date', 'Status', 'Part', 'Quantity', 'Urgency', 'Deliver to', 'Name', 'Company', 'Email', 'Phone', 'Notes', 'Internal note'],
      ...leads.map((lead) => [
        lead.ref,
        lead.created_at.toISOString().slice(0, 10),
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
        lead.internal_note,
      ]),
    ],
    `quote-requests-${currentDay()}.csv`,
  );
}

export async function adminUsers() {
  const users = await query(
    `select u.name, u.email, u.company, u.plan, u.subscription_status, u.created_at,
            u.email_verified_at, coalesce(c.count, 0)::int as searches
     from users u
     left join usage_counters c on c.key = 'search:user:' || u.id::text and c.period = $1
     order by u.created_at desc limit 500`,
    [currentMonth()],
  );
  return {
    users: users.map((user) => ({
      name: user.name,
      email: user.email,
      company: user.company,
      plan: planFor(user).id,
      admin: isAdmin(user),
      verified: Boolean(user.email_verified_at),
      searches: user.searches,
      subscription: user.subscription_status,
      createdAt: user.created_at,
    })),
  };
}
