/* FRAMEO — row shapes shared by the public and admin endpoints */
import { publicUrl } from './storage.js';

const absolute = (p) => /^(https?:|data:|assets\/|\.\/|\/)/.test(String(p || ''));
const resolve = (env, p) => (!p ? '' : (absolute(p) ? String(p) : publicUrl(env, String(p))));

const parse = (v) => {
  if (!v) return {};
  try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; }
};

export const toPublic = (r, env) => {
  const config = parse(r.config);
  /* sticker images are stored as keys; the browser needs the real URL */
  if (Array.isArray(config.stickers)) {
    config.stickers = config.stickers.map((s) => ({ ...s, imageUrl: resolve(env, s.image) }));
  }
  return {
    id: r.id,
    name: r.name,
    visibility: r.visibility,
    image_path: r.image_path,
    image: r.image_url || resolve(env, r.image_path),
    config,
    sort_order: r.sort_order,
    updated_at: r.updated_at
  };
};

export const toAdmin = (r, env) => ({
  ...toPublic(r, env),
  file_id: r.file_id || null,
  created_at: r.created_at,
  approved: !!r.approved_at,
  approved_at: r.approved_at || null
});

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;

/* Mirrors the constraints the old Postgres schema enforced. */
/* iOS Safari refuses a canvas over 16,777,216 pixels (16.7MP), so we refuse it
   before it can ever be rendered there. */
export const MAX_CANVAS_PIXELS = 16777216;

export function validateFrame(f) {
  if (!f || typeof f !== 'object') return 'invalid_frame';
  if (!ID_RE.test(String(f.id || ''))) return 'invalid_id';
  /* the canvas lives inside config, which is what the panel sends */
  const canvas = (f.config && f.config.canvasWidth != null) ? f.config : f;
  const w = Number(canvas.canvasWidth), h = Number(canvas.canvasHeight);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 200 || h < 200) return 'invalid_canvas';
  if (w * h > MAX_CANVAS_PIXELS) return 'canvas_too_large';
  const name = String(f.name || '').trim();
  if (!name || name.length > 120) return 'invalid_name';
  if (f.visibility !== 'public' && f.visibility !== 'private') return 'invalid_visibility';
  /* unlisted frames are found only by their link, so the id is the secret */
  if (f.visibility === 'private' && String(f.id || '').length < 16) return 'weak_unlisted_id';
  if (!f.imagePath || String(f.imagePath).length > 300) return 'invalid_image';
  if (!f.image || String(f.image).length > 600) return 'invalid_image_url';
  const cfg = JSON.stringify(f.config || {});
  if (cfg.length > 200000) return 'config_too_large';
  const order = Number(f.sortOrder || 0);
  if (!Number.isFinite(order)) return 'invalid_sort_order';
  return null;
}
