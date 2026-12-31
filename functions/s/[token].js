/* GET /s/:token — share landing page with server-rendered social preview tags. */
import { first } from '../_lib/db.js';
import { sha256Hex } from '../_lib/session.js';
import { toPublic } from '../_lib/frames.js';

const esc = value => String(value || '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

export async function onRequestGet({ request, params, env }) {
  const token = String(params.token || '').replace(/[^A-Za-z0-9_-]/g, '');
  const url = new URL(request.url);
  const asset = await env.ASSETS.fetch(new URL('/editor.html', url.origin));
  let html = await asset.text();
  let metadata = '';
  if (env.DB && token) {
    const stamp = new Date().toISOString();
    const link = await first(env, `select f.id,f.name,f.image_path,f.image_url,f.config,f.sort_order,f.updated_at
      from share_links s join frames f on f.id=s.frame_id
      where s.token_hash=? and s.revoked_at is null and f.approved_at is not null
        and s.password_hash='' and s.require_account=0
        and not exists (select 1 from share_link_grants g where g.link_id=s.id)
        and (s.expires_at is null or s.expires_at>?) and (s.max_uses is null or s.uses<s.max_uses)`, [await sha256Hex(token), stamp]);
    if (link) {
      const frame = toPublic(link, env);
      const image = /^https?:\/\//i.test(frame.image || '') ? frame.image : url.origin + (String(frame.image || '').startsWith('/') ? frame.image : '/' + frame.image);
      const title = (frame.name || 'فريم متشارك من فريمو') + ' | FRAMEO';
      const description = 'فريم «' + (frame.name || 'فريمو') + '» جاهز للتصميم على FRAMEO.';
      metadata = `<meta property="og:type" content="website"><meta property="og:site_name" content="FRAMEO"><meta property="og:locale" content="ar_AR"><meta property="og:url" content="${esc(request.url)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:alt" content="${esc(frame.name)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}">`;
    }
  }
  const head = '<head>\n  <base href="/">\n  <meta name="robots" content="noindex, nofollow">\n  ' + metadata + '\n  <script>window.__SHARE_TOKEN=' + JSON.stringify(token) + '</script>';
  html = html.replace(/<head>/i, head);
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    }
  });
}
