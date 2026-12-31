/* POST /api/auth/password { current, next } — change your own password.
   The current password is required, and every other session dies with the change;
   the session that made the change stays signed in. */

import { json, fail, readJson } from '../../_lib/http.js';
import { first, run, now } from '../../_lib/db.js';
import { hashPassword, verifyPassword, passwordProblem } from '../../_lib/passwords.js';
import { readSession } from '../../_lib/session.js';

const sameOrigin = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch (e) { return false; }
};

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  if (!sameOrigin(request)) return fail('bad_origin', 403);
  const current = await readSession(env, request);
  if (!current) return fail('unauthorized', 401);

  const body = await readJson(request);
  const oldPassword = String((body && body.current) || '');
  const next = String((body && body.next) || '');
  const problem = passwordProblem(next);
  if (problem) return fail(problem, 400);

  const row = await first(env, 'select password_hash from users where id = ?', [current.user.id]);
  const check = await verifyPassword(row ? row.password_hash : '', oldPassword);
  if (!check.ok) return fail('wrong_password', 403);

  const stamp = now();
  await run(env, 'update users set password_hash = ?, updated_at = ? where id = ?', [await hashPassword(next), stamp, current.user.id]);
  await run(env, 'update sessions set revoked_at = ? where user_id = ? and token_hash != ? and revoked_at is null', [stamp, current.user.id, current.tokenHash]);
  return json({ ok: true });
}
