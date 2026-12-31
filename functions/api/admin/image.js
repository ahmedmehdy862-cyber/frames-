/* POST /api/admin/image — stores one frame image.
   Driver "b2": raw bytes in the body. Driver "github": { data: base64 } so the
   Worker never has to base64-encode a large file inside its 10ms CPU budget. */
import { json, fail } from '../../_lib/http.js';
import { capabilities, putImage } from '../../_lib/storage.js';

const fromBase64 = (s) => {
  const clean = String(s).replace(/^data:[^,]*,/, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function readLimited(request, maxBytes) {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function onRequestPost({ request, env }) {
  const cap = capabilities(env);
  const ext = String(request.headers.get('x-frame-ext') || '').toLowerCase().replace('jpeg', 'jpg');
  if (!cap.allowed.includes(ext)) return fail('unsupported_type', 400);
  const wireLimit = cap.encoding === 'base64' ? Math.ceil(cap.maxBytes * 4 / 3) + 2048 : cap.maxBytes;
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength && declaredLength > wireLimit) return fail('payload_too_large', 413);

  let bytes;
  if (cap.encoding === 'base64') {
    const raw = await readLimited(request, wireLimit);
    if (!raw) return fail('payload_too_large', 413);
    let body;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch (_) { body = null; }
    if (!body || typeof body.data !== 'string') return fail('invalid_body', 400);
    if (body.data.length > Math.ceil(cap.maxBytes * 4 / 3) + 16) return fail('payload_too_large', 413);
    try { bytes = fromBase64(body.data); } catch (e) { return fail('invalid_base64', 400); }
  } else {
    bytes = await readLimited(request, cap.maxBytes);
    if (!bytes) return fail('payload_too_large', 413);
  }
  if (!bytes || !bytes.length) return fail('empty_file', 400);
  if (bytes.byteLength > cap.maxBytes) return fail('payload_too_large', 413);

  try {
    const out = await putImage(env, {
      bytes,
      ext,
      contentType: cap.encoding === 'base64' ? undefined : (request.headers.get('content-type') || undefined)
    });
    return json({ ok: true, ...out }, 201);
  } catch (e) {
    return fail(String((e && e.message) || 'upload_failed'), 502);
  }
}
