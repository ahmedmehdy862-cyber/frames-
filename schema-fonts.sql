/* FRAMEO — fonts a creator uploads for a frame.
   The file itself lives in storage (assets/uploads/ on the github driver), this
   table only names it. `family` is the CSS font-family the @font-face rule and
   the frame config both use, so it never changes for a given row. */
create table if not exists fonts (
  id          text primary key,          -- f-xxxxxxxx
  name        text not null,             -- what the panel shows
  family      text not null unique,      -- frameo-<id>, used in @font-face + config
  weight      text not null default 'normal',
  path        text not null,             -- storage key
  format      text not null,             -- woff2 | woff | truetype | opentype
  bytes       integer not null default 0,
  created_at  text not null,
  created_by  text
);
create index if not exists fonts_created on fonts(created_at);
