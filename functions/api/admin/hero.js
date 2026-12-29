/* POST /api/admin/hero — set the homepage hero image. */
import { json, fail, readJson } from '../../_lib/http.js';
import { run, now } from '../../_lib/db.js';

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const body = await readJson(request);
  const image = String((body && body.image) || '').slice(0, 600);
  const alt = String((body && body.alt) || '').slice(0, 120);
  await run(
    env,
    'insert into site_settings (key, value, updated_at) values (?, ?, ?) on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at',
    ['hero', JSON.stringify({ image, alt }), now()]
  );
  return json({ ok: true, image, alt });
}
