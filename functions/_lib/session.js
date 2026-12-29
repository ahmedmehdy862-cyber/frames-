/* FRAMEO — sessions.
   The cookie carries 32 random bytes; the database keeps only its sha256, so a
   database leak cannot be replayed. Cookie is __Host- prefixed: Secure, Path=/,
   no Domain, which the pages.dev hostname satisfies. */

import { first, run } from './db.js';

const COOKIE = '__Host-frameo_session';
const DAYS = 30;

export const sha256Hex = async (value) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
};

const newToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export function cookieValue(request, name = COOKIE) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq > 0 && trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return '';
}

export const sessionCookie = (value, maxAge = DAYS * 24 * 3600) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

export const clearedCookie = () =>
  `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function createSession(env, userId, request) {
  const value = newToken();
  const tokenHash = await sha256Hex(value);
  const expires = new Date(Date.now() + DAYS * 24 * 3600 * 1000).toISOString();
  const ip = request.headers.get('cf-connecting-ip') || '';
  await run(
    env,
    'insert into sessions (token_hash, user_id, expires_at, user_agent, ip_hash) values (?, ?, ?, ?, ?)',
    [tokenHash, userId, expires, (request.headers.get('user-agent') || '').slice(0, 200), ip ? await sha256Hex(ip) : null]
  );
  return value;
}

export async function readSession(env, request) {
  const value = cookieValue(request);
  if (!value) return null;
  const tokenHash = await sha256Hex(value);
  const row = await first(
    env,
    `select u.id as id, u.email as email, u.display_name as display_name, u.role as role,
            u.status as status, u.email_verified_at as email_verified_at,
            s.expires_at as expires_at, s.last_seen_at as last_seen_at
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = ? and s.revoked_at is null and s.expires_at > ?`,
    [tokenHash, new Date().toISOString()]
  );
  if (!row || row.status !== 'active') return null;
  return {
    tokenHash,
    user: {
      id: row.id, email: row.email, display_name: row.display_name,
      role: row.role, email_verified_at: row.email_verified_at
    }
  };
}

export async function destroySession(env, tokenHash) {
  if (!tokenHash) return;
  await run(env, 'update sessions set revoked_at = ? where token_hash = ?', [new Date().toISOString(), tokenHash]);
}
