/* Fonts a creator uploads, so a frame is not limited to the built-in families.
   GET  /api/admin/fonts            — every font, plus which frames use it
   POST /api/admin/fonts            — { data: base64, name } + x-font-ext header
                                      (driver "b2": raw bytes in the body)
   POST /api/admin/fonts            — { action: 'delete', id }
   A font a frame is set in cannot be deleted: the frame would silently fall back
   to the system font for every visitor who opens it. */
import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run, now } from '../../_lib/db.js';
import { putFont, deleteFont, fontCapabilities, publicUrl } from '../../_lib/storage.js';

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

const fromBase64 = (s) => {
  const clean = String(s).replace(/^data:[^,]*,/, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/* the first bytes of a real font file, so a renamed image is refused here
   instead of sitting in the picker and failing in the browser */
function looksLikeFont(bytes, ext) {
  const b = bytes;
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (ext === 'woff2') return tag(0) === 'wOF2';
  if (ext === 'woff') return tag(0) === 'wOFF';
  if (ext === 'otf') return tag(0) === 'OTTO';
  if (ext === 'ttf') return tag(0) === 'OTTO' || tag(0) === 'true' || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0);
  return false;
}

const shape = (env) => (r, inUse) => ({
  id: r.id,
  name: r.name,
  family: r.family,
  weight: r.weight || 'normal',
  path: r.path,
  url: publicUrl(env, r.path),
  format: r.format || 'woff2',
  bytes: r.bytes || 0,
  created_at: r.created_at,
  in_use: inUse || []
});

/* which frames name this family in their config */
async function usage(env) {
  const rows = await all(env, 'select id, name, config from frames');
  const map = new Map();
  for (const r of rows) {
    let cfg = {};
    try { cfg = typeof r.config === 'string' ? JSON.parse(r.config) : (r.config || {}); } catch (e) { continue; }
    const fams = new Set();
    Object.values(cfg.text && typeof cfg.text === 'object' ? cfg.text : {}).forEach((t) => {
      if (t && t.fontFamily) fams.add(String(t.fontFamily));
    });
    if (cfg.fontFamily) fams.add(String(cfg.fontFamily));
    fams.forEach((f) => {
      if (!map.has(f)) map.set(f, []);
      map.get(f).push({ id: r.id, name: r.name });
    });
  }
  return map;
}

export async function onRequestGet({ env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  let rows = [];
  try { rows = await all(env, 'select * from fonts order by created_at asc'); }
  catch (e) { return json({ fonts: [], limits: fontCapabilities(env), migrated: false }); }
  const used = await usage(env);
  return json({
    fonts: rows.map((r) => shape(env)(r, used.get(r.family) || [])),
    limits: fontCapabilities(env),
    migrated: true
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const cap = fontCapabilities(env);

  /* driver "b2" posts the file itself; github posts base64 so the Worker never
     has to encode a large file inside its CPU budget */
  if (cap.encoding === 'binary') {
    const ext = String(request.headers.get('x-font-ext') || '').toLowerCase();
    const name = clip(decodeURIComponent(request.headers.get('x-font-name') || ''), 60);
    return await store(env, { ext, name, bytes: new Uint8Array(await request.arrayBuffer()) });
  }

  const body = await readJson(request);
  if (!body) return fail('invalid_body', 400);

  if (body.action === 'delete') {
    const id = clip(body.id, 40);
    const row = await first(env, 'select * from fonts where id = ?', [id]);
    if (!row) return fail('not_found', 404);
    const used = await usage(env);
    const frames = used.get(row.family) || [];
    if (frames.length) return json({ error: 'font_in_use', frames }, 409);
    try { await deleteFont(env, { path: row.path }); } catch (e) { /* the row still goes */ }
    await run(env, 'delete from fonts where id = ?', [id]);
    return json({ ok: true, deleted: id });
  }

  const ext = String(request.headers.get('x-font-ext') || '').toLowerCase();
  const name = clip(body.name, 60);
  if (!body.data) return fail('missing_data', 400);
  return await store(env, { ext, name, bytes: fromBase64(body.data) });
}

async function store(env, { ext, name, bytes }) {
  const cap = fontCapabilities(env);
  const e = String(ext || '').toLowerCase().replace(/^\./, '');
  if (!cap.allowed.includes(e)) return fail('unsupported_type', 400);
  if (!bytes || !bytes.length) return fail('empty_file', 400);
  if (bytes.length > cap.maxBytes) return fail('payload_too_large', 413);
  if (!looksLikeFont(bytes, e)) return fail('not_a_font', 400);

  const hex = Array.from(crypto.getRandomValues(new Uint8Array(4)))
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = 'f-' + hex;
  const family = 'frameo-' + hex;

  const stored = await putFont(env, { bytes, ext: e });
  const label = name || ('خط ' + hex);
  await run(
    env,
    'insert into fonts (id, name, family, weight, path, format, bytes, created_at, created_by) values (?,?,?,?,?,?,?,?,?)',
    [id, label, family, 'normal', stored.path, stored.format, bytes.length, now(), null]
  );
  return json({
    ok: true,
    font: { id, name: label, family, weight: 'normal', path: stored.path, url: stored.url, format: stored.format, bytes: bytes.length, in_use: [] }
  });
}
