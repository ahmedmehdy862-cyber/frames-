/* GET  /api/share/:token   resolve a share link and hand back the frame
   POST /api/share/:token   same, for a link that carries a password
   The token is the only secret: the frame's own id never leaves the server. */

import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run } from '../../_lib/db.js';
import { sha256Hex, readSession } from '../../_lib/session.js';
import { verifyPassword } from '../../_lib/passwords.js';
import { toPublic } from '../../_lib/frames.js';

const findLink = async (env, token) => {
  const raw = String(token || '');
  if (!/^[A-Za-z0-9_-]{22,}$/.test(raw)) return null;
  const hash = await sha256Hex(raw);
  return first(
    env,
    `select l.*, f.name as frame_name, f.visibility, f.image_path, f.image_url,
            f.config, f.sort_order, f.updated_at, f.approved_at
       from share_links l join frames f on f.id = l.frame_id
      where l.token_hash = ?`,
    [hash]
  );
};

const logUse = (env, linkId, user, event, request) => run(
  env,
  `insert into share_link_uses (id, link_id, user_id, email, display_name, event, ip_hash, user_agent)
   values (?, ?, ?, ?, ?, ?, ?, ?)`,
  [
    'use_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16),
    linkId,
    user ? user.id : null,
    user ? user.email : null,
    user ? (user.display_name || '') : '',
    event,
    null,
    (request.headers.get('user-agent') || '').slice(0, 200)
  ]
);

async function gate(env, request, link) {
  const stamp = new Date().toISOString();
  if (link.revoked_at) return { status: 410, error: 'link_revoked' };
  if (link.expires_at && link.expires_at <= stamp) return { status: 410, error: 'link_expired' };
  if (link.max_uses != null && link.uses >= link.max_uses) return { status: 410, error: 'link_exhausted' };
  if (!link.approved_at) return { status: 409, error: 'frame_not_approved' };

  const session = await readSession(env, request);
  const user = session ? session.user : null;

  const grants = await all(env, 'select email from share_link_grants where link_id = ?', [link.id]);
  if (grants.length) {
    const emails = grants.map(g => String(g.email).toLowerCase());
    if (!user) return { status: 401, error: 'account_required', needsAccount: true };
    if (!emails.includes(String(user.email).toLowerCase())) {
      await logUse(env, link.id, user, 'denied', request);
      return { status: 403, error: 'not_granted' };
    }
  } else if (link.require_account && !user) {
    return { status: 401, error: 'account_required', needsAccount: true };
  }
  return { user };
}

const serve = async (env, request, link, user) => {
  const stamp = new Date().toISOString();
  const consumed = await first(
    env,
    `update share_links set uses = uses + 1, last_used_at = ?
      where id = ? and revoked_at is null
        and (expires_at is null or expires_at > ?)
        and (max_uses is null or uses < max_uses)
      returning uses`,
    [stamp, link.id, stamp]
  );
  if (!consumed) return fail('link_unavailable', 410);
  await logUse(env, link.id, user, 'open', request);
  const frame = toPublic({
    id: 'shared',
    name: link.frame_name,
    visibility: 'private',
    image_path: link.image_path,
    image_url: link.image_url,
    config: link.config,
    sort_order: link.sort_order,
    updated_at: link.updated_at
  }, env);
  return json({
    frame,
    allow_download: !!link.allow_download,
    expires_at: link.expires_at,
    max_uses: link.max_uses,
    uses: Number(consumed.uses)
  }, 200, { 'cache-control': 'no-store' });
};

export async function onRequestGet({ request, params, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const link = await findLink(env, params.token);
  if (!link) return fail('link_not_found', 404);
  const g = await gate(env, request, link);
  if (g.error) return json({ error: g.error, needs_account: !!g.needsAccount }, g.status);
  if (link.password_hash) return json({ needs_password: true }, 401);
  return serve(env, request, link, g.user);
}

export async function onRequestPost({ request, params, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const link = await findLink(env, params.token);
  if (!link) return fail('link_not_found', 404);
  const g = await gate(env, request, link);
  if (g.error) return json({ error: g.error, needs_account: !!g.needsAccount }, g.status);
  if (link.password_hash) {
    const body = await readJson(request);
    const check = await verifyPassword(link.password_hash, String((body && body.password) || ''));
    if (!check.ok) return fail('wrong_password', 403);
  }
  return serve(env, request, link, g.user);
}
