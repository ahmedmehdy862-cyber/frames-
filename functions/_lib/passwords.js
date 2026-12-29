/* FRAMEO — password hashing.
   PBKDF2-SHA256 through WebCrypto, which is what a Worker has without a
   dependency. 50,000 iterations is what fits the Workers free plan's 10ms CPU
   budget (one hash measures about 6ms); the stored string carries the cost, so
   raising it later is a rehash on the next login, not a migration. */

const SCHEME = 'pbkdf2_sha256';
export const CURRENT_ITERS = 50000;

/* a real hash of a throwaway password: verifying against it when the account
   does not exist keeps the response time the same as a wrong password */
const DUMMY = 'pbkdf2_sha256$50000$8XryLw4h2SlxTDgmWRyIAQ$XmS7bTOLRkasdTpijvMBQyztTxhQY97Gse-i_dHla6A';

const enc = new TextEncoder();

const toB64 = (bytes) => {
  let s = '';
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromB64 = (str) => {
  const p = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256
  );
  return new Uint8Array(bits);
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password, iterations = CURRENT_ITERS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, iterations);
  return `${SCHEME}$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

/* returns { ok, needsRehash }. Pass stored = '' or null for a missing account. */
export async function verifyPassword(stored, password) {
  const value = typeof stored === 'string' && stored.includes('$') ? stored : DUMMY;
  const parts = value.split('$');
  const [scheme, iters, saltB64, hashB64] = parts;
  if (scheme !== SCHEME || !iters || !saltB64 || !hashB64) return { ok: false, needsRehash: false };
  const rounds = Number(iters);
  if (!Number.isFinite(rounds) || rounds < 1000 || rounds > 5000000) return { ok: false, needsRehash: false };
  const want = fromB64(hashB64);
  const got = await derive(String(password), fromB64(saltB64), rounds);
  const ok = sameBytes(want, got);
  return { ok: ok && value !== DUMMY, needsRehash: ok && rounds < CURRENT_ITERS };
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || !password) return 'password_required';
  if (password.length < 10) return 'password_too_short';
  if (password.length > 200) return 'password_too_long';
  return '';
}
