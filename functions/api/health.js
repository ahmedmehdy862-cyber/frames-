/* GET /api/health — what a scheduled check watches. Booleans and counters only.
   The point: he should hear about a problem from us, not from a broken panel. */
import { json } from '../_lib/http.js';
import { first } from '../_lib/db.js';
import { driverName } from '../_lib/storage.js';

export async function onRequestGet({ env }) {
  const storage = driverName(env);
  const out = { ok: false, db: false, stats_tracking: Boolean(env.STATS_SALT), support_email_ready: Boolean(env.RESEND_API_KEY && env.OWNER_EMAIL && env.SUPPORT_FROM), storage, storage_ready: false, write_token: null, frames: null, repo_mb: null, repo_http: null, repo: null };

  try {
    const row = await first(env, 'select count(*) as n from frames');
    out.frames = row ? row.n : 0;
    out.db = true;
  } catch (e) { out.db = false; }

  if (storage === 'github') {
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
    out.storage_ready = out.write_token === true && out.repo_http === 200;
  } else if (storage === 'b2') {
    out.storage_ready = Boolean(env.B2_KEY_ID && env.B2_APP_KEY && env.B2_BUCKET_ID && env.B2_BUCKET_NAME && env.B2_PUBLIC_BASE);
  } else if (storage === 'r2') {
    out.storage_ready = Boolean(env.FRAMEO_BUCKET);
  }

  out.ok = out.db && out.storage_ready && (out.repo_mb === null || out.repo_mb < 800);
  return json(out, out.ok ? 200 : 503, { 'cache-control': 'no-store' });
}
