/* GET /assets/uploads/<file> — serves GitHub-backed uploads, including legacy files
   after new uploads move to B2. Only successful files are cached at the edge. */
const OK_EXT = /\.(webp|png|jpe?g|svg|woff2|woff|ttf|otf)$/i;
const OK_NAME = /^[a-z0-9][a-z0-9._-]{0,120}$/i;

export async function onRequestGet({ params, env, request }) {
  const name = String(params.id || '');
  if (!OK_NAME.test(name) || !OK_EXT.test(name)) return new Response('not found', { status: 404 });

  const path = 'assets/uploads/' + name;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const FONT_TYPE = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
  const sharedHeaders = {
    'content-type': FONT_TYPE[ext] || (ext === 'svg' ? 'image/svg+xml; charset=utf-8' : OK_EXT.test(name) ? 'application/octet-stream' : 'application/octet-stream'),
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff'
  };
  if (ext === 'svg') sharedHeaders['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

  if (env.FRAMEO_BUCKET) {
    try {
      const object = await env.FRAMEO_BUCKET.get(path);
      if (object) {
        const headers = new Headers(sharedHeaders);
        if (object.httpMetadata && object.httpMetadata.contentType) headers.set('content-type', object.httpMetadata.contentType);
        if (object.httpMetadata && object.httpMetadata.cacheControl) headers.set('cache-control', object.httpMetadata.cacheControl);
        if (object.httpEtag) headers.set('etag', object.httpEtag);
        if (object.httpEtag && request.headers.get('if-none-match') === object.httpEtag) return new Response(null, { status: 304, headers });
        return new Response(object.body, { status: 200, headers });
      }
    } catch (_) {
      return new Response('storage unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
    }
  }
  if (!env.GITHUB_REPO) return new Response('not found', { status: 404 });
  const branch = env.GITHUB_BRANCH || 'main';
  // Version the upstream cache key so stale cached 404 responses from the old
  // all-status cache policy cannot keep a newly published upload hidden.
  const raw = 'https://raw.githubusercontent.com/' + env.GITHUB_REPO + '/' + branch + '/' + path + '?frameo-cache=v2';

  let upstream;
  try {
    // The repo is public. Do not send the write token on asset reads: an expired
    // token makes raw.githubusercontent return 404 even though the file exists.
    upstream = await fetch(raw, {
      cf: {
        cacheEverything: true,
        cacheTtlByStatus: { '200-299': 86400, '404': -1, '500-599': -1 }
      }
    });
  } catch (e) {
    return new Response('upstream error', { status: 502 });
  }
  if (!upstream.ok) return new Response('not found', {
    status: upstream.status === 404 ? 404 : 502,
    headers: { 'cache-control': 'no-store' }
  });

  /* a font must go out with its own content type: raw.githubusercontent answers
     application/octet-stream for woff2, and a font served as octet-stream is
     refused by some browsers */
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
