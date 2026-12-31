/* GET /assets/uploads/<file> — serves an uploaded frame image straight from the repo.
   The github driver commits uploads into this repo, so a brand-new file is not part of the
   deployed bundle until the next build. This route fills that gap: it reads the file from the
   repo on demand and lets Cloudflare cache it, so an image shows up the moment it is uploaded
   instead of a minute or two later. */
const OK_EXT = /\.(webp|png|jpe?g|svg|woff2|woff|ttf|otf)$/i;
const OK_NAME = /^[a-z0-9][a-z0-9._-]{0,120}$/i;

export async function onRequestGet({ params, env, request }) {
  const name = String(params.id || '');
  if (!OK_NAME.test(name) || !OK_EXT.test(name)) return new Response('not found', { status: 404 });
  if (String(env.STORAGE_DRIVER || 'github').toLowerCase() !== 'github') return new Response('not found', { status: 404 });
  if (!env.GITHUB_REPO) return new Response('not found', { status: 404 });

  const path = 'assets/uploads/' + name;
  const branch = env.GITHUB_BRANCH || 'main';
  const raw = 'https://raw.githubusercontent.com/' + env.GITHUB_REPO + '/' + branch + '/' + path;

  let upstream;
  try {
    upstream = await fetch(raw, {
      headers: env.GITHUB_TOKEN ? { authorization: 'Bearer ' + env.GITHUB_TOKEN } : {},
      cf: { cacheEverything: true, cacheTtl: 86400 }
    });
  } catch (e) {
    return new Response('upstream error', { status: 502 });
  }
  if (!upstream.ok) return new Response('not found', { status: upstream.status === 404 ? 404 : 502 });

  /* a font must go out with its own content type: raw.githubusercontent answers
     application/octet-stream for woff2, and a font served as octet-stream is
     refused by some browsers */
  const FONT_TYPE = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = FONT_TYPE[ext] || (ext === 'svg' ? 'image/svg+xml; charset=utf-8' : upstream.headers.get('content-type')) || 'application/octet-stream';
  const etag = upstream.headers.get('etag');
  const headers = {
    'content-type': type,
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff'
  };
  if (ext === 'svg') headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  if (etag) headers.etag = etag;
  if (etag && request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  return new Response(upstream.body, { status: 200, headers });
}
