/* GET /api/health — what a scheduled check watches. Booleans and counters only.
   The point: he should hear about a problem from us, not from a broken panel. */
import { json } from '../_lib/http.js';
import { first } from '../_lib/db.js';
import { driverName } from '../_lib/storage.js';

export async function onRequestGet({ env }) {
  const out = { ok: false, db: false, storage: driverName(env), write_token: null, frames: null, repo_mb: null, repo_http: null, repo: null };

  try {
    const row = await first(env, 'select count(*) as n from frames');
    out.frames = row ? row.n : 0;
    out.db = true;
  } catch (e) { out.db = false; }

  if (driverName(env) === 'github') {
    try {
      const res = await fetch('https://api.github.com/user', {
        headers: { authorization: 'Bearer ' + env.GITHUB_TOKEN, 'user-agent': 'frameo-health' }
      });
      out.write_token = res.ok;
    } catch (e) { out.write_token = false; }

    /* how close the repo is to the size GitHub stops liking (about 1 GB) */
    try {
      out.repo = env.GITHUB_REPO ? String(env.GITHUB_REPO) : null;
      const res = await fetch('https://api.github.com/repos/' + env.GITHUB_REPO, {
        headers: { authorization: 'Bearer ' + env.GITHUB_TOKEN, 'user-agent': 'frameo-health' }
      });
      out.repo_http = res.status;
      if (res.ok) {
        const repo = await res.json();
        out.repo_mb = Math.round((repo.size || 0) / 1024);
      }
    } catch (e) { out.repo_http = 'error: ' + String(e && e.message || e).slice(0, 60); }
  }

  out.ok = out.db && out.write_token !== false && (out.repo_mb === null || out.repo_mb < 800);
  return json(out, out.ok ? 200 : 503, { 'cache-control': 'no-store' });
}
