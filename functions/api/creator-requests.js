/* POST /api/creator-requests — a signed-in viewer asks to become a creator.
   One open request per account: asking twice does not stack a queue. */

import { json, fail, readJson } from '../_lib/http.js';
import { first, run, now } from '../_lib/db.js';
import { readSession } from '../_lib/session.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 503);
  const current = await readSession(env, request);
  if (!current) return fail('unauthorized', 401);
  const row = await first(env, 'select id,note,status,created_at,decided_at from creator_requests where user_id = ? order by created_at desc limit 1', [current.user.id]);
  return json({ request: row || null });
}

const sameOrigin = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch (e) { return false; }
};

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  if (!sameOrigin(request)) return fail('bad_origin', 403);
  const current = await readSession(env, request);
  if (!current) return fail('unauthorized', 401);
  if (current.user.role !== 'viewer') return fail('already_creator', 409);

  const body = await readJson(request);
  const note = String((body && body.note) || '').trim().slice(0, 400);
  const open = await first(env, "select id from creator_requests where user_id = ? and status = 'pending'", [current.user.id]);
  if (open) return json({ ok: true, id: open.id, pending: true });

  const id = 'cr_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  await run(
    env,
    `insert into creator_requests (id, user_id, email, note, status, created_at)
     values (?, ?, ?, ?, 'pending', ?)`,
    [id, current.user.id, current.user.email, note, now()]
  );
  return json({ ok: true, id, pending: true }, 201);
}
