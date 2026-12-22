create table if not exists leaderboard (
  email       text primary key,
  username    text not null unique,
  token_hash  text not null,
  total_value numeric not null,
  return_pct  numeric not null,
  updated_at  timestamptz not null default now()
);

create table if not exists digest_subscribers (
  email       text primary key,
  token_hash  text not null,
  watchlist   jsonb not null default '[]',
  enabled     boolean not null default false,
  confirmed   boolean not null default false,
  last_sent   timestamptz,
  created_at  timestamptz not null default now()
);

alter table digest_subscribers add column if not exists confirmed boolean not null default false;

alter table leaderboard enable row level security;
alter table digest_subscribers enable row level security;

create table if not exists auth_users (
  id                      text primary key,
  email                   text not null unique,
  username                text not null unique,
  password_hash           text not null,
  password_salt           text not null,
  phone                   text not null default '',
  telegram_chat_id        text not null default '',
  email_alerts_enabled    boolean not null default true,
  sms_alerts_enabled      boolean not null default false,
  email_verified          boolean not null default false,
  email_verified_at       timestamptz,
  verification_token_hash text,
  verification_expires_at timestamptz,
  reset_token_hash        text,
  reset_expires_at        timestamptz,
  logins                  jsonb not null default '[]',
  created_at              timestamptz not null default now()
);

alter table auth_users add column if not exists telegram_chat_id text not null default '';
alter table auth_users add column if not exists email_verified boolean not null default false;
alter table auth_users add column if not exists email_verified_at timestamptz;
alter table auth_users add column if not exists verification_token_hash text;
alter table auth_users add column if not exists verification_expires_at timestamptz;
alter table auth_users add column if not exists reset_token_hash text;
alter table auth_users add column if not exists reset_expires_at timestamptz;
alter table auth_users enable row level security;

create table if not exists prediction_records (
  id                  text primary key,
  user_email          text not null default 'public',
  symbol              text not null,
  market              text not null,
  prediction_date     text not null,
  entry_price         numeric not null,
  signal              text not null,
  score               numeric not null default 0,
  horizon             integer not null default 7,
  target_price        numeric not null,
  band_low            numeric not null,
  band_high           numeric not null,
  currency_symbol     text not null default '₹',
  resolved_on         text,
  actual_price        numeric,
  direction_correct   boolean,
  error_pct           numeric,
  abs_error           numeric,
  in_band             boolean,
  model_return_pct    numeric,
  buy_hold_return_pct numeric,
  beat_buy_hold       boolean,
  created_at          timestamptz not null default now()
);

create index if not exists idx_prediction_records_user on prediction_records (user_email, prediction_date desc);
alter table prediction_records enable row level security;

create table if not exists user_cloud_state (
  email             text primary key,
  paper_account     jsonb not null default '{}',
  option_orders     jsonb not null default '[]',
  option_risk       jsonb not null default '{}',
  journal_trades    jsonb not null default '[]',
  portfolio         jsonb not null default '[]',
  watchlist         jsonb not null default '[]',
  trade_forecasts   jsonb not null default '[]',
  telegram_chat_id  text not null default '',
  updated_at        timestamptz not null default now()
);

alter table user_cloud_state enable row level security;

create table if not exists price_alerts (
  id               text primary key,
  user_email       text not null,
  symbol           text not null,
  market           text not null,
  alert_type       text not null default 'price',
  direction        text not null,
  target_price     numeric not null default 0,
  target_yield     numeric,
  triggered        boolean not null default false,
  triggered_at     timestamptz,
  triggered_price  numeric,
  notify_email     boolean not null default true,
  notify_telegram  boolean not null default true,
  created_at       text not null,
  updated_at       timestamptz not null default now()
);

create index if not exists idx_price_alerts_active on price_alerts (triggered, user_email);
alter table price_alerts enable row level security;
