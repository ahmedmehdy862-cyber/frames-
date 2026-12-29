/* GET /api/admin/share-links/:id/uses — who opened the link, and when.
   Name, email and date only. The photo itself is never recorded anywhere. */

import { json, fail } from '../../../../_lib/http.js';
import { all, first } from '../../../../_lib/db.js';

export async function onRequestGet({ params, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const link = await first(env, 'select id, frame_id, uses, max_uses from share_links where id = ?', [params.id]);
  if (!link) return fail('not_found', 404);
  const rows = await all(
    env,
    `select used_at, email, display_name, event
       from share_link_uses where link_id = ?
      order by used_at desc limit 200`,
    [params.id]
  );
  return json({
    id: link.id,
    uses: link.uses,
    max_uses: link.max_uses,
    entries: rows.map(r => ({ at: r.used_at, name: r.display_name || '', email: r.email || '', event: r.event }))
  });
}
