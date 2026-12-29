-- =====================================================================
-- FRAMEO — accounts, sessions, rate limits (phase 1a: admin login)
-- Safe to run again. Run after schema.sql.
-- =====================================================================

create table if not exists users (
  id                text primary key,
  email             text not null unique,          -- stored lowercased
  password_hash     text not null default '',      -- '' until the setup link is used
  display_name      text,
  role              text not null default 'viewer' check (role in ('viewer', 'creator', 'admin')),
  status            text not null default 'active' check (status in ('active', 'suspended')),
  email_verified_at text,
  created_at        text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create index if not exists users_role_idx on users (role, created_at);

create table if not exists sessions (
  token_hash   text primary key,                   -- sha256 of the cookie value
  user_id      text not null references users(id) on delete cascade,
  created_at   text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at   text not null,
  revoked_at   text,
  user_agent   text,
  ip_hash      text
);

create index if not exists sessions_user_idx on sessions (user_id, expires_at);

create table if not exists email_tokens (
  token_hash text primary key,                     -- sha256 of the token in the link
  user_id    text not null references users(id) on delete cascade,
  kind       text not null check (kind in ('setup', 'verify_email', 'reset_password')),
  expires_at text not null,
  used_at    text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create index if not exists email_tokens_user_idx on email_tokens (user_id, kind);

create table if not exists rate_limits (
  bucket       text not null,
  window_start integer not null,                   -- unix seconds, floored to the window
  hits         integer not null default 0,
  primary key (bucket, window_start)
);
