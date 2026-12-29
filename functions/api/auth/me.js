/* GET /api/auth/me — the signed-in account, or 401. */
import { json, fail } from '../../_lib/http.js';
import { readSession } from '../../_lib/session.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const current = await readSession(env, request);
  if (!current) return fail('unauthorized', 401);
  const u = current.user;
  return json({
    user: {
      id: u.id,
      email: u.email,
      display_name: u.display_name || u.email.split('@')[0],
      role: u.role,
      email_verified: !!u.email_verified_at
    }
  });
}
