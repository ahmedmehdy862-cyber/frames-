/* GET /api/admin/me — who is signed in through Cloudflare Access. */
import { json } from '../../_lib/http.js';
import { first } from '../../_lib/db.js';

export async function onRequestGet({ data, env }) {
  const email = data.admin.email;
  const row = await first(env, 'select email,display_name,role,active from profiles where email = ?', [email]);
  if (row && !row.active) return json({ error: 'disabled' }, 403);
  const owner = String(env.OWNER_EMAIL || '').toLowerCase();
  const role = row ? row.role : (email === owner ? 'owner' : 'admin');
  return json({
    email,
    display_name: (row && row.display_name) || email.split('@')[0],
    role
  });
}
