/* GET /api/health — what a scheduled check watches. Booleans only, no secrets.
   The point: he should hear about a problem from us, not from a broken panel. */
import { json } from '../_lib/http.js';
import { first } from '../_lib/db.js';
import { driverName } from '../_lib/storage.js';

export async function onRequestGet({ env }) {
  const out = { ok: false, db: false, storage: driverName(env), write_token: null };

  try {
    await first(env, 'select 1 as one');
    out.db = true;
  } catch (e) { out.db = false; }

  if (driverName(env) === 'github') {
    try {
      const res = await fetch('https://api.github.com/user', {
        headers: { authorization: 'Bearer ' + env.GITHUB_TOKEN, 'user-agent': 'frameo-health' }
      });
      out.write_token = res.ok;
    } catch (e) { out.write_token = false; }
  }

  out.ok = out.db && out.write_token !== false;
  return json(out, out.ok ? 200 : 503, { 'cache-control': 'no-store' });
}
