// Database migrations, applied in order. Never edit one that has shipped:
// add a new entry instead.
export const MIGRATIONS = [
  `
  create table users (
    id uuid primary key default gen_random_uuid(),
    email text not null unique,
    name text not null,
    company text,
    password_hash text not null,
    email_verified_at timestamptz,
    plan text not null default 'free',
    stripe_customer_id text unique,
    stripe_subscription_id text,
    subscription_status text,
    current_period_end timestamptz,
    cancel_at_period_end boolean not null default false,
    created_at timestamptz not null default now()
  );

  create table sessions (
    token_hash text primary key,
    user_id uuid not null references users(id) on delete cascade,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
  );
  create index sessions_user on sessions(user_id);

  create table email_tokens (
    token_hash text primary key,
    user_id uuid not null references users(id) on delete cascade,
    purpose text not null,
    expires_at timestamptz not null
  );
  create index email_tokens_user on email_tokens(user_id);

  create table usage_counters (
    key text not null,
    period text not null,
    count integer not null,
    updated_at timestamptz not null default now(),
    primary key (key, period)
  );

  create table cache (
    key text primary key,
    value jsonb not null,
    expires_at timestamptz not null
  );

  create table search_log (
    id bigint generated always as identity primary key,
    user_id uuid references users(id) on delete set null,
    query text not null,
    part_number text,
    country text not null,
    offers integer not null,
    upstream_calls integer not null,
    markets jsonb not null,
    created_at timestamptz not null default now()
  );
  create index search_log_created on search_log(created_at desc);

  create table saved_parts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    query text not null,
    country text not null,
    watch boolean not null default false,
    last_checked_at timestamptz,
    created_at timestamptz not null default now(),
    unique (user_id, query, country)
  );

  create table price_points (
    id bigint generated always as identity primary key,
    saved_part_id uuid not null references saved_parts(id) on delete cascade,
    landed_usd double precision not null,
    offer jsonb not null,
    checked_at timestamptz not null default now()
  );
  create index price_points_part on price_points(saved_part_id, checked_at);

  create table parts_lists (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    name text not null,
    country text not null,
    created_at timestamptz not null default now()
  );
  create index parts_lists_user on parts_lists(user_id, created_at desc);

  create table parts_list_lines (
    id uuid primary key default gen_random_uuid(),
    list_id uuid not null references parts_lists(id) on delete cascade,
    position integer not null,
    part text not null,
    description text,
    quantity integer not null,
    result jsonb,
    priced_at timestamptz
  );
  create index parts_list_lines_list on parts_list_lines(list_id, position);

  create table leads (
    id uuid primary key default gen_random_uuid(),
    ref text not null unique,
    user_id uuid references users(id) on delete set null,
    list_id uuid references parts_lists(id) on delete set null,
    name text not null,
    email text not null,
    company text,
    phone text,
    part text not null,
    quantity text,
    urgency text not null,
    notes text,
    country text not null,
    status text not null default 'new',
    internal_note text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create index leads_created on leads(created_at desc);
  create index leads_user on leads(user_id);
  `,
];
