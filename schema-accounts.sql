-- =====================================================================
-- FRAMEO — creator requests (phase 2a: the accounts slice)
-- Safe to run again. Run after schema-auth.sql.
-- =====================================================================

create table if not exists creator_requests (
  id          text primary key,
  user_id     text not null references users(id) on delete cascade,
  email       text not null,
  note        text not null default '',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at  text,
  decided_by  text
);

create index if not exists creator_requests_status_idx on creator_requests (status, created_at);
create index if not exists creator_requests_user_idx on creator_requests (user_id, status);
