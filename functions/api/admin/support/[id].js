import { fail } from '../../../_lib/http.js';

export async function onRequestGet({ env, params }) {
  if (!env.DB) return fail('db_not_configured', 503);
  const id = String(params.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('not_found', 404);
  const row = await env.DB.prepare('select screenshot_mime,screenshot_b64 from support_reports where id = ?').bind(id).first();
  if (!row || !row.screenshot_b64) return fail('not_found', 404);
  const bytes = Uint8Array.from(atob(row.screenshot_b64), c => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': row.screenshot_mime || 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' } });
}
