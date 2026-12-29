/* FRAMEO — every /api/admin/* request needs a session whose user is an admin.
   Cloudflare Access is gone: this is our own session plus the role column.
   Fails closed: no session, no entry. */

import { readSession } from '../../_lib/session.js';
import { json } from '../../_lib/http.js';

export async function onRequest(context) {
  const { request, env, next, data } = context;
  if (!env.DB) return json({ error: 'db_not_configured' }, 500);
  const current = await readSession(env, request);
  if (!current) return json({ error: 'unauthorized' }, 401);
  if (current.user.role !== 'admin') return json({ error: 'forbidden' }, 403);
  data.admin = {
    id: current.user.id,
    email: current.user.email,
    role: current.user.role,
    display_name: current.user.display_name
  };
  return next();
}
