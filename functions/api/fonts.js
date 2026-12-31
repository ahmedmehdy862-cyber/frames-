/* GET /api/fonts — the fonts a frame can be set in, for the editor and the panel.
   Built-in families live in css/fonts.css; this is only what creators uploaded.
   The URL is included so the panel can preview a font before a frame uses it. */
import { json } from '../_lib/http.js';
import { all } from '../_lib/db.js';
import { publicUrl, fontCapabilities } from '../_lib/storage.js';

const shape = (env) => (r) => ({
  id: r.id,
  name: r.name,
  family: r.family,
  weight: r.weight || 'normal',
  url: publicUrl(env, r.path),
  format: r.format || 'woff2',
  bytes: r.bytes || 0
});

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ fonts: [], limits: fontCapabilities(env) }, 200, { 'cache-control': 'no-store' });
  let rows = [];
  try {
    rows = await all(env, 'select id,name,family,weight,path,format,bytes from fonts order by created_at asc');
  } catch (e) {
    /* the table is created by schema-fonts.sql; an un-migrated database just has no fonts */
    rows = [];
  }
  return json(
    { fonts: rows.map(shape(env)), limits: fontCapabilities(env) },
    200,
    { 'cache-control': 'public, max-age=60' }
  );
}
