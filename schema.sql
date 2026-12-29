-- =====================================================================
-- FRAMEO — Cloudflare D1 schema (SQLite)
-- Run once, in this order: schema.sql, then seed.sql
-- In the dashboard: Workers & Pages -> D1 -> your database -> Console
-- With wrangler:    npx wrangler d1 execute frameo --remote --file=./schema.sql
-- Safe to run again.
-- =====================================================================

create table if not exists frames (
  id          text primary key,
  name        text not null,
  visibility  text not null default 'public' check (visibility in ('public', 'private')),
  -- access key for private frames only; never returned by the public endpoint
  access_key  text,
  -- key inside the storage driver (b2: "frames/<uuid>.webp", seed: "assets/frames/x.webp")
  image_path  text not null,
  -- the URL the browser uses for the image
  image_url   text not null,
  -- storage handle used for deletes (b2 fileId, or the commit sha for the github driver)
  file_id     text,
  -- canvas size, photo area, text fields, stickers, layer order, all as JSON
  config      text not null default '{}',
  sort_order  integer not null default 0,
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create index if not exists frames_public_idx on frames (visibility, sort_order, updated_at);

create table if not exists site_settings (
  key        text primary key,
  value      text not null default '{}',
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Who may use the admin panel. Cloudflare Access decides who can reach the page;
-- this table only carries the display name and the owner/admin role.
create table if not exists profiles (
  email        text primary key,
  display_name text,
  role         text not null default 'admin' check (role in ('owner', 'admin')),
  active       integer not null default 1,
  created_at   text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
