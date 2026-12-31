/* Creator-only API surface. It never grants access to the admin routes. */
import { readSession } from '../../_lib/session.js';
import { json } from '../../_lib/http.js';

export async function onRequest({ request, env, next, data }) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 503);
  const current = await readSession(env, request);
  if (!current) return json({ error: 'unauthorized' }, 401);
  if (current.user.role !== 'creator' && current.user.role !== 'admin') return json({ error: 'creator_approval_required' }, 403);
  data.creator = { id: current.user.id, email: current.user.email, role: current.user.role, display_name: current.user.display_name };
  return next();
}
