/* Creators can manage only frames they created. Every save returns the frame to review. */
import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run, now } from '../../_lib/db.js';
import { toAdmin, validateFrame } from '../../_lib/frames.js';
import { mirrorPublicFrames } from '../../_lib/mirror.js';

const refreshPublic = async env => {
  const rows = await all(env, 'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where visibility = ? and approved_at is not null order by sort_order asc, updated_at desc', ['public']);
  return mirrorPublicFrames(env, rows);
};

export async function onRequestGet({ env, data }) {
  const rows = await all(env, 'select id,name,visibility,image_path,image_url,file_id,config,sort_order,created_at,updated_at,approved_at from frames where created_by = ? order by updated_at desc', [data.creator.id]);
  return json({ frames: rows.map(r => toAdmin(r, env)) });
}

export async function onRequestPost({ request, env, data }) {
  const origin = request.headers.get('origin');
  try { if (!origin || new URL(origin).origin !== new URL(request.url).origin) return fail('bad_origin', 403); }
  catch (_) { return fail('bad_origin', 403); }
  const body = await readJson(request);
  const frame = body && body.frame;
  const previousId = String(body && body.previousId || '');
  const invalid = validateFrame(frame);
  if (invalid) return fail(invalid, 400);
  const stamp = now();
  const existing = previousId
    ? await first(env, 'select id from frames where id = ? and created_by = ?', [previousId, data.creator.id])
    : await first(env, 'select id from frames where id = ?', [frame.id]);
  if (previousId && !existing) return fail('not_found', 404);
  if (!previousId && existing) return fail('frame_id_taken', 409);
  const cols = [String(frame.name).trim(), frame.visibility, String(frame.imagePath), String(frame.image), frame.fileId || null,
    JSON.stringify(frame.config || {}), Number(frame.sortOrder || 0), stamp];
  if (existing) {
    await run(env, 'update frames set id=?,name=?,visibility=?,image_path=?,image_url=?,file_id=?,config=?,sort_order=?,updated_at=?,approved_at=null,approved_by=null where id=? and created_by=?',
      [frame.id, ...cols, previousId, data.creator.id]);
  } else {
    await run(env, 'insert into frames (id,name,visibility,image_path,image_url,file_id,config,sort_order,updated_at,created_by,approved_at,approved_by,created_at) values (?,?,?,?,?,?,?,?,?,?,null,null,?)',
      [frame.id, ...cols, data.creator.id, stamp]);
  }
  const row = await first(env, 'select id,name,visibility,image_path,image_url,file_id,config,sort_order,created_at,updated_at,approved_at from frames where id = ? and created_by = ?', [frame.id, data.creator.id]);
  return json({ ok: true, frame: toAdmin(row, env), status: 'pending_review', mirror: await refreshPublic(env) }, existing ? 200 : 201);
}
