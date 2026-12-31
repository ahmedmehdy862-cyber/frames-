/* GET /api/settings/hero — the homepage hero image setting.
   Returns the stored key plus the URL the browser should use. */
import { json } from '../../_lib/http.js';
import { first } from '../../_lib/db.js';
import { publicUrl, siblingVariant } from '../../_lib/storage.js';

const absolute = (p) => /^(https?:|data:|assets\/|\.\/|\/)/.test(p);

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const row = await first(env, 'select value from site_settings where key = ?', ['hero']);
  let value = {};
  try { value = row ? JSON.parse(row.value) : {}; } catch (e) { value = {}; }
  const image = String(value.image || '');
  const small = String(value.image640 || '') || (await siblingVariant(env, image, '-640'));
  const url = image ? (absolute(image) ? image : publicUrl(env, image)) : '';
  return json(
    {
      image,
      url,
      /* the browser picks with srcset; empty means the single big file is all we have */
      url640: small ? (absolute(small) ? small : publicUrl(env, small)) : '',
      alt: String(value.alt || '')
    },
    200,
    { 'cache-control': 'public, max-age=60' }
  );
}
