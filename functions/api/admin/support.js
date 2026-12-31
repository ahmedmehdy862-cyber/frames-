import { json, fail } from '../../_lib/http.js';

const TABLE = `create table if not exists support_reports (
  id text primary key, created_at text not null, message text not null,
  contact text, page text not null, frame_id text, screenshot_mime text,
  screenshot_b64 text, visitor text not null, email_sent integer not null default 0
)`;

export async function onRequestGet({ env }) {
  if (!env.DB) return fail('db_not_configured', 503);
  try {
    await env.DB.prepare(TABLE).run();
    const { results = [] } = await env.DB.prepare('select id,created_at,message,contact,page,frame_id,screenshot_mime,email_sent from support_reports order by created_at desc limit 50').all();
    return json({ reports: results });
  } catch (_) { return fail('support_storage_unavailable', 503); }
}
