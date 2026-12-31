import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { one, query, transaction } from './db.js';
import { sendEmail } from './email.js';
import { HttpError, readCookie } from './http.js';
import { searchUsage, throttle, used, currentMonth } from './limits.js';
import { isAdmin, planFor } from './plans.js';
import { emailField, textField } from './validate.js';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_COOKIE = 'pm_session';
const SESSION_DAYS = 30;

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

// ── Passwords ───────────────────────────────────────────────────────────────

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password.normalize('NFKC'), salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [, N, r, p, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return timingSafeEqual(actual, expected);
}

// Checked when no account matches, so response time does not reveal which
// email addresses are registered.
let decoyHash;

function passwordField(body, field = 'password') {
  const value = body[field];
  if (typeof value !== 'string' || value.length < 10) {
    throw new HttpError(400, 'invalid', 'Use a password of at least 10 characters.', { field });
  }
  if (value.length > 200) {
    throw new HttpError(400, 'invalid', 'Use a password of 200 characters or fewer.', { field });
  }
  return value;
}

// ── Sessions ────────────────────────────────────────────────────────────────

function sessionCookie(ctx, value, maxAge) {
  const secure = ctx.url.protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function startSession(ctx, userId) {
  const token = newToken();
  await query(
    `insert into sessions (token_hash, user_id, expires_at)
     values ($1, $2, now() + make_interval(days => $3::int))`,
    [sha256(token), userId, SESSION_DAYS],
  );
  return { 'set-cookie': sessionCookie(ctx, token, SESSION_DAYS * 86_400) };
}

export async function userFromRequest(request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return one(
    `select u.* from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
}

// ── Email links ─────────────────────────────────────────────────────────────

const LINK_HOURS = { verify: 48, reset: 1 };

async function createEmailToken(userId, purpose) {
  const token = newToken();
  await transaction(async (run) => {
    await run('delete from email_tokens where user_id = $1 and purpose = $2', [userId, purpose]);
    await run(
      `insert into email_tokens (token_hash, user_id, purpose, expires_at)
       values ($1, $2, $3, now() + make_interval(hours => $4::int))`,
      [sha256(token), userId, purpose, LINK_HOURS[purpose]],
    );
  });
  return token;
}

const linkExpired = () =>
  new HttpError(400, 'link_expired', 'This link has expired or was already used. Please request a new one.');

async function sendVerification(ctx, user) {
  const token = await createEmailToken(user.id, 'verify');
  return sendEmail({
    to: user.email,
    subject: 'Confirm your email address',
    paragraphs: [`Hi ${user.name},`, 'Please confirm this is your email address. The link works for 48 hours.'],
    button: { label: 'Confirm email', url: `${ctx.baseUrl}/verify?token=${token}` },
  });
}

// ── Route handlers ──────────────────────────────────────────────────────────

/** What the browser is allowed to know about the signed-in user. */
async function describeUser(user) {
  const plan = planFor(user);
  return {
    name: user.name,
    email: user.email,
    company: user.company,
    emailVerified: Boolean(user.email_verified_at),
    awaitsConfirmation: !user.email_verified_at && config.canEmail(user.email),
    admin: isAdmin(user),
    plan: plan.id,
    limits: plan,
    subscription: user.stripe_subscription_id
      ? {
          status: user.subscription_status,
          renewsAt: user.current_period_end,
          cancelsAtPeriodEnd: user.cancel_at_period_end,
        }
      : null,
    photos: {
      used: Math.min(await used(`photo:user:${user.id}`, currentMonth()), plan.photosPerMonth),
      limit: plan.photosPerMonth,
    },
  };
}

export async function me(ctx) {
  return {
    user: ctx.user ? await describeUser(ctx.user) : null,
    searches: await searchUsage(ctx),
    country: ctx.country,
  };
}

export async function signUp(ctx) {
  const body = await ctx.json();
  const email = emailField(body);
  const name = textField(body, 'name', { label: 'Name', min: 1, max: 100 });
  const company = textField(body, 'company', { label: 'Company', max: 120 });
  const password = passwordField(body);
  await throttle('signup', ctx.visitor, 20, 3600); // offices often share one address

  const user = await one(
    `insert into users (email, name, company, password_hash) values ($1, $2, $3, $4)
     on conflict (email) do nothing returning *`,
    [email, name, company || null, await hashPassword(password)],
  );
  if (!user) {
    throw new HttpError(409, 'account_exists', 'An account with this email already exists. Log in instead.', {
      field: 'email',
    });
  }
  const headers = await startSession(ctx, user.id);
  await sendVerification(ctx, user);
  return ctx.respond({ user: await describeUser(user) }, { status: 201, headers });
}

export async function logIn(ctx) {
  const body = await ctx.json();
  const email = emailField(body);
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  await throttle('login-ip', ctx.visitor, 30, 900);
  await throttle('login-account', `${ctx.visitor}:${sha256(email)}`, 8, 900);

  const user = await one('select * from users where email = $1', [email]);
  decoyHash ??= await hashPassword(newToken());
  const matches = await verifyPassword(password, user?.password_hash ?? decoyHash);
  if (!user || !matches) {
    throw new HttpError(401, 'wrong_login', 'That email and password do not match an account.');
  }
  return ctx.respond({ user: await describeUser(user) }, { headers: await startSession(ctx, user.id) });
}

export async function logOut(ctx) {
  const token = readCookie(ctx.request, SESSION_COOKIE);
  if (token) await query('delete from sessions where token_hash = $1', [sha256(token)]);
  return ctx.respond({ ok: true }, { headers: { 'set-cookie': sessionCookie(ctx, '', 0) } });
}

export async function resendVerification(ctx) {
  if (ctx.user.email_verified_at) return { ok: true };
  await throttle('verify', ctx.user.id, 5, 3600);
  if (!(await sendVerification(ctx, ctx.user))) {
    throw new HttpError(503, 'email_unavailable', 'We could not send the email just now. Please try again later.');
  }
  return { ok: true };
}

/**
 * The link only works for someone signed in to that same account. Otherwise a
 * stranger could sign up with your address and have you confirm it for them.
 */
export async function verifyEmail(ctx) {
  const { token } = await ctx.json();
  const row = await one(
    `delete from email_tokens
     where token_hash = $1 and purpose = 'verify' and user_id = $2 and expires_at > now()
     returning user_id`,
    [sha256(String(token ?? '')), ctx.user.id],
  );
  if (!row) throw linkExpired();
  await query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [ctx.user.id]);
  return { ok: true };
}

export async function requestReset(ctx) {
  const email = emailField(await ctx.json());
  await throttle('reset-ip', ctx.visitor, 10, 3600);
  await throttle('reset-account', sha256(email), 3, 3600);
  if (!config.emailReady) {
    throw new HttpError(503, 'email_unavailable', 'Password reset is not available right now. Please contact support.');
  }
  const user = await one('select * from users where email = $1', [email]);
  if (user) {
    const token = await createEmailToken(user.id, 'reset');
    await sendEmail({
      to: user.email,
      subject: 'Reset your password',
      paragraphs: [
        `Hi ${user.name},`,
        'Use this link to choose a new password. It works for one hour. If you did not ask for it, you can ignore this email.',
      ],
      button: { label: 'Choose a new password', url: `${ctx.baseUrl}/reset?token=${token}` },
    });
  }
  // Same answer either way, so this cannot be used to look up accounts.
  return { ok: true };
}

export async function resetPassword(ctx) {
  const body = await ctx.json();
  const password = passwordField(body);
  await throttle('reset-use', ctx.visitor, 20, 3600);
  const passwordHash = await hashPassword(password);

  const user = await transaction(async (run) => {
    const [row] = await run(
      `delete from email_tokens where token_hash = $1 and purpose = 'reset' and expires_at > now() returning user_id`,
      [sha256(String(body.token ?? ''))],
    );
    if (!row) throw linkExpired();
    // Sign out everywhere: whoever knew the old password loses access.
    await run('delete from sessions where user_id = $1', [row.user_id]);
    // Following a link sent to the address also proves it is theirs.
    const [updated] = await run(
      `update users set password_hash = $2, email_verified_at = coalesce(email_verified_at, now())
       where id = $1 returning *`,
      [row.user_id, passwordHash],
    );
    return updated;
  });
  return ctx.respond({ user: await describeUser(user) }, { headers: await startSession(ctx, user.id) });
}

export async function updateProfile(ctx) {
  const body = await ctx.json();
  const name = textField(body, 'name', { label: 'Name', min: 1, max: 100 });
  const company = textField(body, 'company', { label: 'Company', max: 120 });
  const user = await one('update users set name = $2, company = $3 where id = $1 returning *', [
    ctx.user.id,
    name,
    company || null,
  ]);
  return { user: await describeUser(user) };
}

/** Confirms the current password before a sensitive change. */
export async function requirePassword(ctx, password) {
  await throttle('password-check', ctx.user.id, 10, 900);
  if (typeof password !== 'string' || !(await verifyPassword(password.slice(0, 200), ctx.user.password_hash))) {
    throw new HttpError(403, 'wrong_password', 'That is not your current password.', { field: 'currentPassword' });
  }
}

export async function changePassword(ctx) {
  const body = await ctx.json();
  const password = passwordField(body);
  await requirePassword(ctx, body.currentPassword);
  const passwordHash = await hashPassword(password);
  await transaction(async (run) => {
    await run('update users set password_hash = $2 where id = $1', [ctx.user.id, passwordHash]);
    await run('delete from sessions where user_id = $1', [ctx.user.id]);
  });
  return ctx.respond({ ok: true }, { headers: await startSession(ctx, ctx.user.id) });
}
