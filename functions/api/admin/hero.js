/* GET  /api/admin/hero — the current hero image, so the panel can show it.
   POST /api/admin/hero — set the homepage hero image. */
import { json, fail, readJson } from '../../_lib/http.js';
import { first, run, now } from '../../_lib/db.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const body = await readJson(request);
  const image = String((body && body.image) || '').slice(0, 600);
  const image640 = String((body && body.image640) || '').slice(0, 600);
  const alt = String((body && body.alt) || '').slice(0, 120);
  await run(
    env,
    'insert into site_settings (key, value, updated_at) values (?, ?, ?) on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at',
    ['hero', JSON.stringify({ image, image640, alt }), now()]
  );
  return json({ ok: true, image, image640, alt });
}

export async function onRequestGet({ env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const row = await first(env, "select value from site_settings where key = 'hero'");
  let value = {};
  try { value = row && row.value ? JSON.parse(row.value) : {}; } catch (e) { value = {}; }
  return json({ image: String((value && value.image) || ''), alt: String((value && value.alt) || '') });
}
