/* GET /api/frames/:id?key=... — a private frame, checked here on the server.
   The access key never reaches a browser except as the link the owner shares. */
import { json, sameSecret } from '../../_lib/http.js';
import { first } from '../../_lib/db.js';
import { toPublic } from '../../_lib/frames.js';

export async function onRequestGet({ params, request, env }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const key = new URL(request.url).searchParams.get('key') || '';
  const row = await first(
    env,
    'select id,name,visibility,access_key,image_path,image_url,config,sort_order,updated_at from frames where id = ? and visibility = ?',
    [params.id, 'private']
  );
  if (!row) return json({ frame: null }, 404);
  if (!sameSecret(String(row.access_key || ''), key)) return json({ frame: null }, 403);
  return json({ frame: toPublic(row, env) });
}
