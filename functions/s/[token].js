/* GET /s/:token — the link a creator sends.
   The token stays in the path: this serves the real editor page with the token
   injected server-side, so it never lands in a query string or a Referer. */

export async function onRequestGet({ request, params, env }) {
  const token = String(params.token || '').replace(/[^A-Za-z0-9_-]/g, '');
  const url = new URL(request.url);
  const asset = await env.ASSETS.fetch(new URL('/editor.html', url.origin));
  let html = await asset.text();
  const head = '<head>\n  <base href="/">\n  <meta name="robots" content="noindex, nofollow">\n  <script>window.__SHARE_TOKEN=' + JSON.stringify(token) + '</script>';
  html = html.replace(/<head>/i, head);
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    }
  });
}
