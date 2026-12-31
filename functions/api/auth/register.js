/* POST /api/auth/register { display_name, email, password }
   Public registration always creates a viewer. Creator access needs admin approval. */
import { json, fail } from '../../_lib/http.js';
import { first, run, now } from '../../_lib/db.js';
import { hashPassword, passwordProblem } from '../../_lib/passwords.js';
import { createSession, sessionCookie, sha256Hex } from '../../_lib/session.js';

const sameOrigin = request => {
  const origin = request.headers.get('origin');
  try { return !!origin && new URL(origin).origin === new URL(request.url).origin; } catch (_) { return false; }
};

async function readSmallJson(request, maxBytes) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch (_) { return null; }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 503);
  if (!sameOrigin(request)) return fail('bad_origin', 403);
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 8192) return fail('payload_too_large', 413);
  const body = await readSmallJson(request, 8192);
  const email = String(body && body.email || '').trim().toLowerCase();
  const displayName = String(body && body.display_name || '').trim().slice(0, 80);
  const password = String(body && body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return fail('invalid_email', 400);
  if (!displayName) return fail('missing_name', 400);
  const passwordError = passwordProblem(password);
  if (passwordError) return fail(passwordError, 400);

  const stamp = now();
  const windowStart = Math.floor(Date.now() / 900000) * 900;
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const bucket = 'register:' + await sha256Hex(ip);
  const hit = await first(env, 'select hits from rate_limits where bucket = ? and window_start = ?', [bucket, windowStart]);
  if (Number(hit && hit.hits || 0) >= 8) return fail('too_many_attempts', 429);
  await run(env, 'insert into rate_limits (bucket,window_start,hits) values (?,?,1) on conflict(bucket,window_start) do update set hits = hits + 1', [bucket, windowStart]);

  if (await first(env, 'select id from users where email = ?', [email])) return fail('email_exists', 409);
  const id = 'u_' + crypto.randomUUID().replace(/-/g, '');
  const hash = await hashPassword(password);
  try {
    await run(env, "insert into users (id,email,password_hash,display_name,role,status,created_at,updated_at) values (?,?,?,?, 'viewer','active',?,?)", [id, email, hash, displayName, stamp, stamp]);
  } catch (_) { return fail('registration_failed', 409); }
  const session = await createSession(env, id, request);
  return json({ ok: true, user: { id, email, display_name: displayName, role: 'viewer' } }, 201, { 'set-cookie': sessionCookie(session) });
}
