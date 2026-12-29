/* GET /api/admin/profiles — read-only list of who the panel knows about.
   Accounts themselves are created and removed in Cloudflare Access, not here. */
import { json, fail } from '../../_lib/http.js';
import { all } from '../../_lib/db.js';

export async function onRequestGet({ env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const rows = await all(env, 'select email, display_name, role, active, created_at from profiles order by created_at asc');
  return json({
    profiles: rows.map(r => ({
      id: r.email,
      email: r.email,
      display_name: r.display_name,
      role: r.role,
      active: !!r.active,
      created_at: r.created_at
    })),
    managed_by: 'cloudflare_access'
  });
}
