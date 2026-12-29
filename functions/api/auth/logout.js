/* POST /api/auth/logout — revokes the session row and clears the cookie. */
import { json } from '../../_lib/http.js';
import { readSession, destroySession, clearedCookie } from '../../_lib/session.js';

export async function onRequestPost({ request, env }) {
  if (env.DB) {
    const current = await readSession(env, request);
    if (current) await destroySession(env, current.tokenHash);
  }
  return json({ ok: true }, 200, { 'set-cookie': clearedCookie() });
}
