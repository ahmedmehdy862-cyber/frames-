-- =====================================================================
-- FRAMEO — share links, grants, usage log, frame approval
-- One-time migration (the ALTERs below fail if run twice). Run after schema-auth.sql.
-- =====================================================================

-- frames need an approval stamp before they can be shared.
-- Existing rows are the owner's own work, so they start approved.
alter table frames add column created_by text;
alter table frames add column approved_at text;
alter table frames add column approved_by text;

update frames set approved_at = coalesce(approved_at, created_at) where approved_at is null;

create table if not exists share_links (
  id              text primary key,
  token_hash      text not null unique,
  frame_id        text not null,
  created_by      text,
  label           text not null default '',
  password_hash   text not null default '',
  require_account integer not null default 0,
  allow_download  integer not null default 1,
  expires_at      text,
  max_uses        integer,
  uses            integer not null default 0,
  revoked_at      text,
  last_used_at    text,
  created_at      text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create index if not exists share_links_frame_idx on share_links (frame_id, created_at);
create index if not exists share_links_created_idx on share_links (created_by, created_at);

create table if not exists share_link_grants (
  link_id    text not null,
  email      text not null,
  granted_by text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (link_id, email)
);

create table if not exists share_link_uses (
  id           text primary key,
  link_id      text not null,
  used_at      text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  user_id      text,
  email        text,
  display_name text,
  event        text not null default 'open' check (event in ('open', 'denied', 'download')),
  ip_hash      text,
  user_agent   text
);

create index if not exists share_link_uses_link_idx on share_link_uses (link_id, used_at);
