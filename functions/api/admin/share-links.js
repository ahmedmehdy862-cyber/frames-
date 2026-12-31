/* Share links — the creator's side.
   GET  /api/admin/share-links?frame=<id>   links + grants for one frame
   POST /api/admin/share-links              create | revoke | grant | ungrant
   The token is returned exactly once, when the link is created: only its
   sha256 is stored, so a database leak cannot be replayed as a live link. */

import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run, now } from '../../_lib/db.js';
import { sha256Hex } from '../../_lib/session.js';
import { hashPassword, passwordProblem } from '../../_lib/passwords.js';

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DAY = 24 * 3600 * 1000;

const newToken = () => {
  /* 128 random bits keep links compact while remaining impractical to guess. */
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const shape = (r, grants) => ({
  id: r.id,
  label: r.label || '',
  frame_id: r.frame_id,
  created_at: r.created_at,
  expires_at: r.expires_at,
  max_uses: r.max_uses,
  uses: r.uses,
  require_account: !!r.require_account,
  allow_download: !!r.allow_download,
  has_password: !!r.password_hash,
  revoked_at: r.revoked_at,
  last_used_at: r.last_used_at,
  grants: grants || []
});

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const frameId = new URL(request.url).searchParams.get('frame') || '';
  const rows = frameId
    ? await all(env, 'select * from share_links where frame_id = ? order by created_at desc', [frameId])
    : await all(env, 'select * from share_links order by created_at desc limit 200');
  const grants = await all(env, 'select link_id, email, created_at from share_link_grants order by created_at asc');
  const byLink = new Map();
  grants.forEach(g => {
    if (!byLink.has(g.link_id)) byLink.set(g.link_id, []);
    byLink.get(g.link_id).push({ email: g.email, created_at: g.created_at });
  });
  return json({ links: rows.map(r => shape(r, byLink.get(r.id) || [])) });
}

export async function onRequestPost({ request, env, data }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const body = await readJson(request);
  if (!body) return fail('bad_request', 400);
  const action = clip(body.action, 20);
  const stamp = now();

  if (action === 'create') {
    const frameId = clip(body.frame_id, 63);
    const frame = frameId ? await first(env, 'select id, name, approved_at from frames where id = ?', [frameId]) : null;
    if (!frame) return fail('not_found', 404);
    /* a frame has to be approved before it can be shared at all */
    if (!frame.approved_at) return fail('frame_not_approved', 409);

    const days = body.days === null || body.days === undefined || body.days === '' ? 30 : Math.round(Number(body.days));
    const maxUses = body.max_uses === null || body.max_uses === undefined || body.max_uses === ''
      ? null
      : Math.max(1, Math.round(Number(body.max_uses)));
    const password = String(body.password || '');
    if (password) {
      const problem = passwordProblem(password);
      if (problem) return fail(problem, 400);
    }

    const token = newToken();
    const id = 'sl_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    const expiresAt = Number.isFinite(days) && days > 0 ? new Date(Date.now() + days * DAY).toISOString() : null;
    await run(
      env,
      `insert into share_links (id, token_hash, frame_id, created_by, label, password_hash,
        require_account, allow_download, expires_at, max_uses, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, await sha256Hex(token), frameId, data.admin.id, clip(body.label, 80),
        password ? await hashPassword(password) : '',
        body.require_account ? 1 : 0,
        body.allow_download === false ? 0 : 1,
        expiresAt, maxUses, stamp
      ]
    );
    const origin = new URL(request.url).origin;
    return json({ ok: true, id, url: `${origin}/s/${token}`, expires_at: expiresAt, max_uses: maxUses }, 201);
  }

  const id = clip(body.id, 60);
  const link = id ? await first(env, 'select * from share_links where id = ?', [id]) : null;
  if (!link) return fail('not_found', 404);

  if (action === 'revoke') {
    await run(env, 'update share_links set revoked_at = ? where id = ? and revoked_at is null', [stamp, id]);
    return json({ ok: true, id, revoked_at: stamp });
  }
  if (action === 'grant') {
    const email = clip(body.email, 200).toLowerCase();
    if (!EMAIL.test(email)) return fail('invalid_email', 400);
    await run(
      env,
      'insert into share_link_grants (link_id, email, granted_by, created_at) values (?, ?, ?, ?) on conflict(link_id, email) do nothing',
      [id, email, data.admin.id, stamp]
    );
    return json({ ok: true, id, email });
  }
  if (action === 'ungrant') {
    await run(env, 'delete from share_link_grants where link_id = ? and email = ?', [id, clip(body.email, 200).toLowerCase()]);
    return json({ ok: true, id });
  }
  return fail('unknown_action', 400);
}
