/* POST /api/events — one page view, from the visitor's browser.
   Body: { path, referrer, frame, kind }. No cookies, no ids, nothing stored that
   identifies a person: the visitor hash is salted with the date and thrown away.
   Answers 204 always, so a blocked or failed beacon never affects the page. */
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

async function sha16(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

const host = (u) => {
  try { return new URL(u).host.replace(/^www\./, '').slice(0, 60); } catch (e) { return ''; }
};

async function readSmallJson(request) {
  if (!request.body) return null;
  try {
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    return null;
  }
}

export async function onRequestPost({ request, env }) {
  const done = new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  if (!env.DB || !env.STATS_SALT) return done;
  const body = await readSmallJson(request);
  if (!body || typeof body !== 'object') return done;

  const path = clip(body.path, 120) || '/';
  const kind = ['view', 'frame_open', 'export'].includes(body.kind) ? body.kind : 'view';
  const referrer = host(body.referrer || '');
  const frame = /^[A-Za-z0-9_-]{1,63}$/.test(String(body.frame || '')) ? String(body.frame) : null;
  const ua = request.headers.get('user-agent') || '';
  const device = /Mobile|Android|iPhone|iPad/i.test(ua) ? 'phone' : 'desktop';

  /* daily salt: yesterday's hashes cannot be compared with today's, by design */
  const day = new Date().toISOString().slice(0, 10);
  const ip = request.headers.get('cf-connecting-ip') || '';
  const visitor = await sha16(day + '|' + env.STATS_SALT + '|' + ip + '|' + ua);

  try {
    await env.DB.prepare(
      'insert into page_events (ts, kind, path, frame_id, referrer, visitor, device) values (?,?,?,?,?,?,?)'
    ).bind(new Date().toISOString(), kind, path, frame, referrer, visitor, device).run();
  } catch (e) {
    /* a missing table or a busy database must never surface to the visitor */
  }
  return done;
}
