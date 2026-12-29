/* GET /api/admin/me — who is signed in. The middleware already proved the role. */
import { json } from '../../_lib/http.js';

export async function onRequestGet({ data }) {
  const a = data.admin;
  return json({
    id: a.id,
    email: a.email,
    display_name: a.display_name || String(a.email).split('@')[0],
    role: a.role,
    active: true
  });
}
