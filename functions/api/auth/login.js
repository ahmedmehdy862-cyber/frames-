/* POST /api/auth/login  { email, password }
   Origin-checked, rate limited in D1, and it spends the same hash time whether
   or not the account exists. Success sets the __Host-frameo_session cookie. */

import { json, fail, readJson } from '../../_lib/http.js';
import { first, run } from '../../_lib/db.js';
import { verifyPassword, hashPassword } from '../../_lib/passwords.js';
import { createSession, sessionCookie, sha256Hex } from '../../_lib/session.js';

const WINDOW = 900;          // 15 minutes
const LIMIT_EMAIL = 5;
const LIMIT_IP = 20;

const sameOrigin = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch (e) { return false; }
};

const countHits = async (env, bucket, windowStart) => {
  const row = await first(env, 'select hits from rate_limits where bucket = ? and window_start = ?', [bucket, windowStart]);
  return row ? row.hits : 0;
};

const addHit = (env, bucket, windowStart) => run(
  env,
  'insert into rate_limits (bucket, window_start, hits) values (?, ?, 1) on conflict(bucket, window_start) do update set hits = hits + 1',
  [bucket, windowStart]
);

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  if (!sameOrigin(request)) return fail('bad_origin', 403);

  const body = await readJson(request);
  const email = String((body && body.email) || '').trim().toLowerCase();
  const password = String((body && body.password) || '');
  if (!email || !password) return fail('missing_fields', 400);

  const windowStart = Math.floor(Date.now() / 1000 / WINDOW) * WINDOW;
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const emailBucket = 'login:e:' + await sha256Hex(email);
  const ipBucket = 'login:i:' + await sha256Hex(ip);

  if (await countHits(env, emailBucket, windowStart) >= LIMIT_EMAIL) return fail('too_many_attempts', 429);
  if (await countHits(env, ipBucket, windowStart) >= LIMIT_IP) return fail('too_many_attempts', 429);

  const user = await first(
    env,
    'select id, email, display_name, role, status, password_hash from users where email = ?',
    [email]
  );

  const check = await verifyPassword(user ? user.password_hash : '', password);
  if (!user || !check.ok) {
    await addHit(env, emailBucket, windowStart);
    await addHit(env, ipBucket, windowStart);
    return fail('invalid_credentials', 401);
  }
  if (user.status !== 'active') return fail('account_disabled', 403);

  if (check.needsRehash) {
    const fresh = await hashPassword(password);
    await run(env, 'update users set password_hash = ?, updated_at = ? where id = ?', [fresh, new Date().toISOString(), user.id]);
  }

  const token = await createSession(env, user.id, request);
  return json(
    { user: { id: user.id, email: user.email, display_name: user.display_name, role: user.role } },
    200,
    { 'set-cookie': sessionCookie(token) }
  );
}
