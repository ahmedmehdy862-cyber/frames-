/* The one-time admin setup link.
   GET  /api/auth/setup?t=<token>   -> { valid, email }
   POST /api/auth/setup  { token, password }
   The token is minted by the provisioner, stored as sha256, single use, 24h, and
   it dies for good once the account has a password. */

import { json, fail, readJson } from '../../_lib/http.js';
import { first, run } from '../../_lib/db.js';
import { hashPassword, passwordProblem } from '../../_lib/passwords.js';
import { createSession, sessionCookie, sha256Hex } from '../../_lib/session.js';

const sameOrigin = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch (e) { return false; }
};

const lookup = async (env, token) => {
  if (!token || token.length < 20) return null;
  const tokenHash = await sha256Hex(token);
  return first(
    env,
    `select t.token_hash, t.user_id, u.email, u.display_name
       from email_tokens t join users u on u.id = t.user_id
      where t.token_hash = ? and t.kind = 'setup' and t.used_at is null
        and t.expires_at > ? and (u.password_hash is null or u.password_hash = '')`,
    [tokenHash, new Date().toISOString()]
  );
};

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const token = new URL(request.url).searchParams.get('t') || '';
  const row = await lookup(env, token);
  return json({ valid: !!row, email: row ? row.email : null });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  if (!sameOrigin(request)) return fail('bad_origin', 403);

  const body = await readJson(request);
  const token = String((body && body.token) || '');
  const password = String((body && body.password) || '');
  const problem = passwordProblem(password);
  if (problem) return fail(problem, 400);

  const row = await lookup(env, token);
  if (!row) return fail('invalid_token', 400);

  const stamp = new Date().toISOString();
  const hash = await hashPassword(password);
  const updated = await run(
    env,
    "update users set password_hash = ?, email_verified_at = coalesce(email_verified_at, ?), updated_at = ? where id = ? and (password_hash is null or password_hash = '')",
    [hash, stamp, stamp, row.user_id]
  );
  if (!updated || !updated.meta || updated.meta.changes !== 1) return fail('invalid_token', 400);
  await run(env, 'update email_tokens set used_at = ? where token_hash = ?', [stamp, row.token_hash]);
  await run(env, "update email_tokens set used_at = ? where user_id = ? and kind = 'setup' and used_at is null", [stamp, row.user_id]);

  const session = await createSession(env, row.user_id, request);
  return json({ ok: true, email: row.email }, 200, { 'set-cookie': sessionCookie(session) });
}
