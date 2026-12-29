/* POST /api/admin/frames — create or update one frame.
   body: { frame, previousId? } */
import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run, now } from '../../_lib/db.js';
import { toAdmin, validateFrame } from '../../_lib/frames.js';
import { mirrorPublicFrames } from '../../_lib/mirror.js';

/* the public list lives in git too, so a lost database is not lost frames */
async function mirror(env) {
  const rows = await all(env, 'select id,name,visibility,image_path,image_url,config,sort_order,updated_at from frames where visibility = ? and approved_at is not null order by sort_order asc, updated_at desc', ['public']);
  return mirrorPublicFrames(env, rows);
}

/* GET /api/admin/frames — every frame, public and private, for the panel. */
export async function onRequestGet({ env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const rows = await all(
    env,
    'select id,name,visibility,image_path,image_url,file_id,config,sort_order,created_at,updated_at,approved_at from frames order by sort_order asc, created_at desc'
  );
  return json({ frames: rows.map(r => toAdmin(r, env)) });
}

export async function onRequestPost({ request, env, data }) {
  const body = await readJson(request);
  const f = body && body.frame;
  const previousId = body && body.previousId ? String(body.previousId) : '';
  const bad = validateFrame(f);
  if (bad) return fail(bad, 400);
  if (!env.DB) return fail('db_not_configured', 500);

  const cols = {
    name: String(f.name).trim(),
    visibility: f.visibility,
    image_path: String(f.imagePath),
    image_url: String(f.image),
    file_id: f.fileId ? String(f.fileId) : null,
    config: JSON.stringify(f.config || {}),
    sort_order: Number(f.sortOrder || 0),
    updated_at: now()
  };
  const values = Object.values(cols);
  const sets = Object.keys(cols).map(k => `${k} = ?`).join(', ');

  if (previousId) {
    const existing = await first(env, 'select id from frames where id = ?', [previousId]);
    if (existing) {
      await run(env, `update frames set id = ?, ${sets} where id = ?`, [f.id, ...values, previousId]);
      return json({ ok: true, id: f.id, created: false, mirror: await mirror(env) });
    }
  }
  const already = await first(env, 'select id from frames where id = ?', [f.id]);
  if (already) {
    await run(env, `update frames set ${sets} where id = ?`, [...values, f.id]);
    return json({ ok: true, id: f.id, created: false, mirror: await mirror(env) });
  }
  const keys = ['id', ...Object.keys(cols), 'created_by', 'approved_at', 'approved_by'];
  const creator = (data && data.admin && data.admin.id) || null;
  const stamp = now();
  await run(
    env,
    `insert into frames (${keys.join(', ')}, created_at) values (${keys.map(() => '?').join(', ')}, ?)`,
    [f.id, ...values, creator, stamp, creator, stamp]
  );
  return json({ ok: true, id: f.id, created: true, mirror: await mirror(env) });
}
