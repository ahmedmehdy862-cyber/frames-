/* DELETE /api/admin/frames/:id — removes the row and its stored image. */
import { json, fail } from '../../../_lib/http.js';
import { first, run } from '../../../_lib/db.js';
import { deleteImage } from '../../../_lib/storage.js';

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
  return json({ ok: true });
}
