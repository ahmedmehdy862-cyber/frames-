/* GET /api/frames/:id — one frame by its id.
   Listed frames are in /api/frames; unlisted ones are simply not in that list,
   so the only way in is a link that carries the id. Nothing else to check. */
import { json } from '../../_lib/http.js';
import { first } from '../../_lib/db.js';
import { toPublic } from '../../_lib/frames.js';
import { publicUrl, siblingVariant } from '../../_lib/storage.js';

export async function onRequestGet({ params, env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const row = await first(
    env,
    'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where id = ? and approved_at is not null',
    [params.id]
  );
  if (!row) return json({ frame: null }, 404);
  const frame = toPublic(row, env);
  if (!frame.thumb && row.image_path) {
    const s = await siblingVariant(env, row.image_path, '-480');
    if (s) frame.thumb = publicUrl(env, s);
  }
  return json({ frame });
}
