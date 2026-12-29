/* GET /api/settings/hero — the homepage hero image setting.
   Returns the stored key plus the URL the browser should use. */
import { json } from '../../_lib/http.js';
import { first } from '../../_lib/db.js';
import { publicUrl } from '../../_lib/storage.js';

const absolute = (p) => /^(https?:|data:|assets\/|\.\/|\/)/.test(p);

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const row = await first(env, 'select value from site_settings where key = ?', ['hero']);
  let value = {};
  try { value = row ? JSON.parse(row.value) : {}; } catch (e) { value = {}; }
  const image = String(value.image || '');
  return json(
    {
      image,
      url: image ? (absolute(image) ? image : publicUrl(env, image)) : '',
      alt: String(value.alt || '')
    },
    200,
    { 'cache-control': 'public, max-age=60' }
  );
}
