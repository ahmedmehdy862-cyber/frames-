/* POST /api/creator/image — authenticated creator upload using the configured storage driver. */
import { json, fail } from '../../_lib/http.js';
import { capabilities, putImage } from '../../_lib/storage.js';

const fromBase64 = value => {
  const bin = atob(String(value).replace(/^data:[^,]*,/, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

async function readLimited(request, maxBytes) {
  if (!request.body) return null;
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

export async function onRequestPost({ request, env }) {
  const cap = capabilities(env);
  const ext = String(request.headers.get('x-frame-ext') || '').toLowerCase().replace('jpeg', 'jpg');
  if (!cap.allowed.includes(ext)) return fail('unsupported_type', 400);
  const limit = cap.encoding === 'base64' ? Math.ceil(cap.maxBytes * 4 / 3) + 2048 : cap.maxBytes;
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared && declared > limit) return fail('payload_too_large', 413);
  const raw = await readLimited(request, limit);
  if (!raw) return fail('payload_too_large', 413);
  let bytes = raw;
  if (cap.encoding === 'base64') {
    let body;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch (_) { return fail('invalid_body', 400); }
    if (!body || typeof body.data !== 'string' || body.data.length > Math.ceil(cap.maxBytes * 4 / 3) + 16) return fail('payload_too_large', 413);
    try { bytes = fromBase64(body.data); } catch (_) { return fail('invalid_base64', 400); }
  }
  if (!bytes.length) return fail('empty_file', 400);
  if (bytes.byteLength > cap.maxBytes) return fail('payload_too_large', 413);
  try { return json({ ok: true, ...await putImage(env, { bytes, ext }) }, 201); }
  catch (e) { return fail(String(e && e.message || 'upload_failed'), 502); }
}
