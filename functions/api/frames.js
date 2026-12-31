/* GET /api/frames — the public frame list. No key, no session, cacheable for a minute. */
import { json } from '../_lib/http.js';
import { all } from '../_lib/db.js';
import { toPublic } from '../_lib/frames.js';
import { publicUrl, siblingVariant } from '../_lib/storage.js';

/* A card is ~150px wide; the full design is 1080px. If the frame has no stored
   thumbnail, use the -480 copy next to its image when one exists. */
async function withThumb(env, row) {
  const f = toPublic(row, env);
  if (!f.thumb && row.image_path) {
    const s = await siblingVariant(env, row.image_path, '-480');
    if (s) f.thumb = publicUrl(env, s);
  }
  return f;
}

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const rows = await all(
    env,
    'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where visibility = ? and approved_at is not null order by sort_order asc, updated_at desc',
    ['public']
  );
  return json({ frames: await Promise.all(rows.map(r => withThumb(env, r))) }, 200, {
    'cache-control': 'public, max-age=30, stale-while-revalidate=120'
  });
}
