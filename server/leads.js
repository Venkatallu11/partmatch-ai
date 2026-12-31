import { randomInt } from 'node:crypto';
import { config } from './config.js';
import { chosenCountry } from './countries.js';
import { one, query } from './db.js';
import { sendEmail } from './email.js';
import { HttpError } from './http.js';
import { throttle } from './limits.js';
import { choiceField, emailField, textField, uuidParam } from './validate.js';

export const URGENCIES = { standard: 'Standard', urgent: 'Urgent, within a week', emergency: 'Machine down' };
export const LEAD_STATUSES = ['new', 'contacted', 'quoted', 'won', 'lost'];

// No 0/O or 1/I/L, so a reference can be read out over the phone.
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newRef = () => `PM-${Array.from({ length: 8 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join('')}`;

export async function createLead(ctx) {
  if (!config.quotesReady) {
    throw new HttpError(503, 'not_configured', 'Quote requests are not open yet. Please check back later.', {
      log: 'a quote request was refused, because nobody would be told: set up email and ADMIN_EMAILS',
    });
  }
  const body = await ctx.json(20_000);
  // People never see this field. Bots fill it in, and get a polite nothing.
  if (body.website) return ctx.respond({ ref: newRef() }, { status: 201 });

  const lead = {
    name: textField(body, 'name', { label: 'Name', min: 1, max: 100 }),
    email: emailField(body),
    company: textField(body, 'company', { label: 'Company', max: 120 }),
    phone: textField(body, 'phone', { label: 'Phone', max: 40 }),
    part: textField(body, 'part', { label: 'Part', min: 2, max: 300 }),
    quantity: textField(body, 'quantity', { label: 'Quantity', max: 60 }),
    urgency: choiceField(body, 'urgency', Object.keys(URGENCIES), { label: 'Urgency' }),
    notes: textField(body, 'notes', { label: 'Notes', max: 3000, multiline: true }),
    country: chosenCountry(body.country, ctx.country),
  };

  let list = null;
  if (body.listId) {
    list = await one('select id, name from parts_lists where id = $1 and user_id = $2', [
      uuidParam(String(body.listId)),
      ctx.user?.id ?? null,
    ]);
    if (!list) throw new HttpError(404, 'not_found', 'This parts list does not exist.');
  }
  await throttle('lead', ctx.visitor, 20, 3600);

  const { ref } = await one(
    `insert into leads (ref, user_id, list_id, name, email, company, phone, part, quantity, urgency, notes, country)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning ref`,
    [
      newRef(),
      ctx.user?.id ?? null,
      list?.id ?? null,
      lead.name,
      lead.email,
      lead.company || null,
      lead.phone || null,
      lead.part,
      lead.quantity || null,
      lead.urgency,
      lead.notes || null,
      lead.country,
    ],
  );

  // The request is safely stored by now, so a failed email loses nothing.
  await sendEmail({
    to: config.leadsEmail,
    replyTo: lead.email,
    subject: `${lead.urgency === 'emergency' ? 'MACHINE DOWN: ' : ''}Quote request ${ref}`,
    paragraphs: ['A new quote request came in. Reply to this email to answer the customer directly.'],
    rows: [
      ['Reference', ref],
      ['Part', lead.part],
      ...(list ? [['Parts list', list.name]] : []),
      ['Quantity', lead.quantity || 'Not given'],
      ['Urgency', URGENCIES[lead.urgency]],
      ['Deliver to', lead.country],
      ['Name', lead.name],
      ['Company', lead.company || 'Not given'],
      ['Email', lead.email],
      ['Phone', lead.phone || 'Not given'],
      ['Notes', lead.notes || 'None'],
    ],
    button: { label: 'Open quote requests', url: `${ctx.baseUrl}/admin` },
  });
  return ctx.respond({ ref }, { status: 201 });
}

/** The signed-in user's own requests. */
export async function listOwnLeads(ctx) {
  const rows = await query(
    'select ref, part, quantity, urgency, status, created_at from leads where user_id = $1 order by created_at desc',
    [ctx.user.id],
  );
  return { requests: rows.map(({ created_at, ...row }) => ({ ...row, createdAt: created_at })) };
}
