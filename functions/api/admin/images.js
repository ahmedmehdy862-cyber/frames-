/* POST /api/admin/images — batch delete, or copy one stored image.
   body: { action: 'delete', items: [{ path, fileId }] } | { action: 'copy', path } */
import { json, fail, readJson } from '../../_lib/http.js';
import { deleteImage, copyImage } from '../../_lib/storage.js';

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  const action = body && body.action;

  if (action === 'delete') {
    const items = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
    let removed = 0;
    for (const it of items) {
      try {
        if (await deleteImage(env, { path: String(it.path || ''), fileId: it.fileId || null })) removed++;
      } catch (e) { /* keep going, one bad key must not stop the rest */ }
    }
    return json({ ok: true, removed });
  }

  if (action === 'copy') {
    try {
      const out = await copyImage(env, { path: String(body.path || '') });
      return json({ ok: true, ...out }, 201);
    } catch (e) {
      return fail(String((e && e.message) || 'copy_failed'), 502);
    }
  }

  return fail('unknown_action', 400);
}
