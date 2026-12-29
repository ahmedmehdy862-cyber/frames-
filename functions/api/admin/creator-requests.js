/* GET  /api/admin/creator-requests — the queue, pending first.
   POST /api/admin/creator-requests { id, action: 'approve' | 'reject' }
   Approving promotes the requester to creator in the same step, so there is no
   second place to remember. */

import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run, now } from '../../_lib/db.js';

export async function onRequestGet({ env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const rows = await all(
    env,
    `select r.id, r.user_id, r.email, r.note, r.status, r.created_at, r.decided_at,
            u.display_name, u.role, u.status as user_status
       from creator_requests r left join users u on u.id = r.user_id
      order by case r.status when 'pending' then 0 else 1 end, r.created_at desc
      limit 200`
  );
  const pending = rows.filter(r => r.status === 'pending').length;
  return json({ requests: rows, pending });
}

export async function onRequestPost({ request, env, data }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const body = await readJson(request);
  const id = String((body && body.id) || '').slice(0, 60);
  const action = String((body && body.action) || '');
  if (!id || !['approve', 'reject'].includes(action)) return fail('bad_request', 400);

  const row = await first(env, 'select id, user_id, status from creator_requests where id = ?', [id]);
  if (!row) return fail('not_found', 404);
  if (row.status !== 'pending') return fail('already_decided', 409);

  const stamp = now();
  if (action === 'approve') {
    const user = await first(env, 'select id, role, status from users where id = ?', [row.user_id]);
    if (!user) return fail('not_found', 404);
    if (user.role === 'viewer') {
      await run(env, "update users set role = 'creator', updated_at = ? where id = ?", [stamp, user.id]);
    }
  }
  await run(
    env,
    'update creator_requests set status = ?, decided_at = ?, decided_by = ? where id = ?',
    [action === 'approve' ? 'approved' : 'rejected', stamp, data.admin.id, id]
  );
  return json({ ok: true, id, status: action === 'approve' ? 'approved' : 'rejected' });
}
