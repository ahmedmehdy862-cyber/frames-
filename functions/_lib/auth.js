/* FRAMEO — Cloudflare Access identity check for admin endpoints.
   Verifies the Cf-Access-Jwt-Assertion header against the team's published certs.
   Requires env.ACCESS_TEAM_DOMAIN (e.g. "yourteam.cloudflareaccess.com") and env.ACCESS_AUD. */
let certs = { at: 0, keys: null };

/* Access serves the signing certs on the protected hostname too, so the team
   domain is optional. Set ACCESS_TEAM_DOMAIN to pin it to the org instead. */
function certsUrl(env, request) {
  if (env.ACCESS_TEAM_DOMAIN) return `https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`;
  return new URL('/cdn-cgi/access/certs', request.url).toString();
}

const b64urlBytes = (s) => {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const b64urlText = (s) => new TextDecoder().decode(b64urlBytes(s));

async function keys(env, request) {
  if (certs.keys && Date.now() - certs.at < 3600 * 1000) return certs.keys;
  const res = await fetch(certsUrl(env, request));
  if (!res.ok) throw new Error('access_certs_unavailable');
  const data = await res.json();
  const map = {};
  for (const jwk of data.keys || []) map[jwk.kid] = jwk;
  certs = { at: Date.now(), keys: map };
  return map;
}

export async function verifyAccess(request, env) {
  if (!env.ACCESS_AUD) return null;
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;
  let header, payload;
  try { header = JSON.parse(b64urlText(h)); payload = JSON.parse(b64urlText(p)); } catch (e) { return null; }
  if (header.alg !== 'RS256' || !header.kid) return null;

  const aud = payload.aud;
  const audOk = Array.isArray(aud) ? aud.includes(env.ACCESS_AUD) : aud === env.ACCESS_AUD;
  if (!audOk) return null;
  if (payload.exp && payload.exp * 1000 < Date.now()) return null;

  let map;
  try { map = await keys(env, request); } catch (e) { return null; }
  const jwk = map[header.kid];
  if (!jwk) return null;

  let key;
  try {
    key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  } catch (e) { return null; }

  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`)
  );
  if (!ok) return null;

  return { email: String(payload.email || '').toLowerCase(), sub: payload.sub || '' };
}
