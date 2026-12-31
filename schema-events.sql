/* FRAMEO — page events, for the owner's own numbers.
   No images, no third-party analytics, no cookies: one row per page view with a
   salted daily hash instead of an identity, so "visitors" means distinct browsers
   per day and nothing can be joined across days. */
create table if not exists page_events (
  id        integer primary key autoincrement,
  ts        text not null,
  kind      text not null default 'view',   -- view | frame_open | export
  path      text not null,                  -- /, /about.html, /editor.html
  frame_id  text,
  referrer  text,                           -- host only, never a full URL
  visitor   text,                           -- sha256(daily salt + ip + ua), first 16 hex
  device    text                            -- phone | desktop
);
create index if not exists page_events_ts on page_events(ts);
create index if not exists page_events_path on page_events(path, ts);
