/* FRAMEO — JSON helpers for Pages Functions */
export const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra
    }
  });

export const fail = (code, status = 400) => json({ error: code }, status);

export async function readJson(request) {
  try { return await request.json(); } catch (e) { return null; }
}

/* Constant-time-ish string compare, so a wrong access key leaks nothing by timing. */
export function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
