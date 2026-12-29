/* FRAMEO — every /api/admin/* request must come through Cloudflare Access. */
import { verifyAccess } from '../../_lib/auth.js';
import { json } from '../../_lib/http.js';

export async function onRequest(context) {
  const { request, env, next, data } = context;
  const who = await verifyAccess(request, env);
  if (!who || !who.email) return json({ error: 'unauthorized' }, 401);
  data.admin = who;
  return next();
}
