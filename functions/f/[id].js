import { first } from '../_lib/db.js';
import { toPublic } from '../_lib/frames.js';

const esc = value => String(value || '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

export async function onRequestGet({ request, params, env }) {
  const id = String(params.id || '');
  const row = env.DB && await first(env, `select id,name,visibility,image_path,image_url,config,sort_order,updated_at
    from frames where id = ? and approved_at is not null
      and (visibility = 'public' or (visibility = 'private' and length(id) >= 16))`, [id]);
  if (!row) return new Response('الفريم غير متاح', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const frame = toPublic(row, env), origin = new URL(request.url).origin;
  const target = origin + '/editor.html?frame=' + encodeURIComponent(frame.id);
  const image = /^https?:\/\//i.test(frame.image || '') ? frame.image : origin + (String(frame.image || '').startsWith('/') ? frame.image : '/' + frame.image);
  const title = (frame.name || 'فريم من فريمو') + ' | FRAMEO';
  const description = 'صمّم صورتك على فريم «' + (frame.name || 'فريمو') + '» من FRAMEO.';
  const robots = row.visibility === 'private' ? '<meta name="robots" content="noindex,nofollow">' : '';
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${robots}<meta property="og:type" content="website"><meta property="og:site_name" content="FRAMEO"><meta property="og:locale" content="ar_AR"><meta property="og:url" content="${esc(request.url)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:alt" content="${esc(frame.name)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}"><meta http-equiv="refresh" content="0;url=${esc(target)}"><link rel="canonical" href="${esc(request.url)}"></head><body><p>بنفتح لك الفريم… <a href="${esc(target)}">ابدأ التصميم</a></p><script>location.replace(${JSON.stringify(target)})</script></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff', ...(row.visibility === 'private' ? { 'x-robots-tag': 'noindex, nofollow' } : {}) } });
}
