/* GET /api/frames — the public frame list. No key, no session, cacheable for a minute. */
import { json } from '../_lib/http.js';
import { all } from '../_lib/db.js';
import { toPublic } from '../_lib/frames.js';

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const rows = await all(
    env,
    'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where visibility = ? and approved_at is not null order by sort_order asc, updated_at desc',
    ['public']
  );
  return json({ frames: rows.map(r => toPublic(r, env)) }, 200, { 'cache-control': 'public, max-age=60' });
}
