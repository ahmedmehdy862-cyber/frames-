/* GET /api/frames/:id — one frame by its id.
   Listed frames are in /api/frames; unlisted ones are simply not in that list,
   so the only way in is a link that carries the id. Nothing else to check. */
import { json } from '../../_lib/http.js';
import { first } from '../../_lib/db.js';
import { toPublic } from '../../_lib/frames.js';

export async function onRequestGet({ params, env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const row = await first(
    env,
    'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where id = ?',
    [params.id]
  );
  if (!row) return json({ frame: null }, 404);
  return json({ frame: toPublic(row, env) });
}
