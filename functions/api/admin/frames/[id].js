/* DELETE /api/admin/frames/:id — removes the row and its stored image. */
import { json, fail, readJson } from '../../../_lib/http.js';
import { all, first, run, now } from '../../../_lib/db.js';
import { deleteImage } from '../../../_lib/storage.js';
import { mirrorPublicFrames } from '../../../_lib/mirror.js';

export async function onRequestDelete({ params, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const row = await first(env, 'select id, image_path, file_id from frames where id = ?', [params.id]);
  if (!row) return fail('not_found', 404);
  try {
    await deleteImage(env, { path: row.image_path, fileId: row.file_id });
  } catch (e) {
    /* the row still goes: an orphan image is recoverable, a broken frame is not */
  }
  await run(env, 'delete from frames where id = ?', [params.id]);
  const rows = await all(env, 'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where visibility = ? order by sort_order asc, updated_at desc', ['public']);
  return json({ ok: true, mirror: await mirrorPublicFrames(env, rows) });
}

/* POST /api/admin/frames/:id { action: 'approve' | 'unapprove' }
   Only an approved frame can be listed publicly or shared. An admin creating a
   frame approves it in the same step; this is for the frames creators submit. */
export async function onRequestPost({ request, params, env, data }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const body = await readJson(request);
  const action = String((body && body.action) || '');
  if (!['approve', 'unapprove'].includes(action)) return fail('bad_request', 400);
  const row = await first(env, 'select id from frames where id = ?', [params.id]);
  if (!row) return fail('not_found', 404);
  const stamp = now();
  if (action === 'approve') {
    await run(env, 'update frames set approved_at = ?, approved_by = ? where id = ?', [stamp, data.admin.id, params.id]);
  } else {
    await run(env, 'update frames set approved_at = null, approved_by = null where id = ?', [params.id]);
  }
  const rows = await all(env, 'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where visibility = ? and approved_at is not null order by sort_order asc, updated_at desc', ['public']);
  return json({ ok: true, id: params.id, approved: action === 'approve', mirror: await mirrorPublicFrames(env, rows) });
}
