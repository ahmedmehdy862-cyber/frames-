import { json, fail } from '../_lib/http.js';

const clip = (value, limit) => String(value == null ? '' : value).trim().slice(0, limit);
const TABLE = `create table if not exists support_reports (
  id text primary key, created_at text not null, message text not null,
  contact text, page text not null, frame_id text, screenshot_mime text,
  screenshot_b64 text, visitor text not null, email_sent integer not null default 0
)`;

async function readBody(request, maxBytes) {
  const reader = request.body && request.body.getReader();
  if (!reader) return null;
  const parts = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch (_) { return null; }
}
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 503);
  const origin = request.headers.get('origin');
  if (origin) {
    try { if (new URL(origin).host !== new URL(request.url).host) return fail('origin_not_allowed', 403); }
    catch (_) { return fail('origin_not_allowed', 403); }
  }
  const body = await readBody(request, 850000);
  const message = clip(body && body.message, 3000);
  const contact = clip(body && body.contact, 160);
  const page = clip(body && body.page, 180) || '/';
  const frame = /^[A-Za-z0-9_-]{1,63}$/.test(String((body && body.frame) || '')) ? String(body.frame) : null;
  if (!body || message.length < 8) return fail('message_too_short', 400);
  if (contact && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact)) return fail('invalid_contact', 400);
  const screenshot = typeof body.screenshot === 'string' ? body.screenshot : '';
  let mime = null, b64 = null;
  if (screenshot) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(screenshot);
    if (!match || match[2].length > 700000) return fail('invalid_screenshot', 400);
    mime = match[1]; b64 = match[2];
  }

  try { await env.DB.prepare(TABLE).run(); } catch (_) { return fail('support_storage_unavailable', 503); }
  const now = new Date();
  const ip = request.headers.get('cf-connecting-ip') || '';
  const ua = request.headers.get('user-agent') || '';
  const salt = env.STATS_SALT || 'frameo-support-rate-limit';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(now.toISOString().slice(0,10) + '|' + salt + '|' + ip + '|' + ua));
  const visitor = [...new Uint8Array(digest)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
  const since = now.toISOString().slice(0, 10) + 'T00:00:00.000Z';
  const count = await env.DB.prepare('select count(*) as n from support_reports where visitor = ? and created_at >= ?').bind(visitor, since).first();
  if (Number((count && count.n) || 0) >= 5) return fail('rate_limited', 429);

  const id = crypto.randomUUID();
  const createdAt = now.toISOString();
  await env.DB.prepare('insert into support_reports (id,created_at,message,contact,page,frame_id,screenshot_mime,screenshot_b64,visitor,email_sent) values (?,?,?,?,?,?,?,?,?,0)')
    .bind(id, createdAt, message, contact || null, page, frame, mime, b64, visitor).run();

  let emailSent = false;
  let emailStatus = 'not_configured';
  if (env.RESEND_API_KEY && env.OWNER_EMAIL && env.SUPPORT_FROM) {
    const attachment = b64 ? [{ filename: 'frameo-support-screenshot.' + (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'), content: b64, content_type: mime }] : undefined;
    const mail = {
      from: env.SUPPORT_FROM, to: [env.OWNER_EMAIL], subject: 'بلاغ دعم جديد من فريمو',
      text: `بلاغ جديد في فريمو\nالوقت: ${createdAt}\nالصفحة: ${page}\nالفريم: ${frame || '-'}\nتواصل: ${contact || '-'}\n\n${message}`,
      html: `<h2>بلاغ دعم جديد من فريمو</h2><p><b>الوقت:</b> ${esc(createdAt)}<br><b>الصفحة:</b> ${esc(page)}<br><b>الفريم:</b> ${esc(frame || '-')}<br><b>وسيلة التواصل:</b> ${esc(contact || '-')}</p><pre style="white-space:pre-wrap;font:inherit">${esc(message)}</pre>`,
      ...(attachment ? { attachments: attachment } : {})
    };
    try {
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify(mail) });
      emailSent = response.ok;
      emailStatus = response.ok ? 'sent' : 'provider_rejected';
      if (emailSent) await env.DB.prepare('update support_reports set email_sent = 1 where id = ?').bind(id).run();
    } catch (_) { emailSent = false; emailStatus = 'provider_unavailable'; }
  }
  return json({ ok: true, id, email_sent: emailSent, email_status: emailStatus });
}
