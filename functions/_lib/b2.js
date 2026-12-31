/* FRAMEO — Backblaze B2 native API client (server side only).
   The application key lives in the Pages environment, never in the browser. */
let account = null;

const hex = (buf) => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');

export async function authorize(env) {
  if (account && account.expiresAt > Date.now()) return account;
  if (!env.B2_KEY_ID || !env.B2_APP_KEY) throw new Error('b2_not_configured');
  const res = await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    headers: { authorization: 'Basic ' + btoa(`${env.B2_KEY_ID}:${env.B2_APP_KEY}`) }
  });
  if (!res.ok) throw new Error('b2_auth_failed');
  const data = await res.json();
  const storage = (data.apiInfo && data.apiInfo.storageApi) || {};
  const apiUrl = storage.apiUrl || data.apiUrl;
  const downloadUrl = storage.downloadUrl || data.downloadUrl;
  if (!apiUrl || !data.authorizationToken) throw new Error('b2_auth_failed');
  account = { apiUrl, downloadUrl, token: data.authorizationToken, expiresAt: Date.now() + 20 * 3600 * 1000 };
  return account;
}

export async function uploadUrl(env) {
  const a = await authorize(env);
  if (!env.B2_BUCKET_ID) throw new Error('b2_not_configured');
  const res = await fetch(`${a.apiUrl}/b2api/v3/b2_get_upload_url`, {
    method: 'POST',
    headers: { authorization: a.token, 'content-type': 'application/json' },
    body: JSON.stringify({ bucketId: env.B2_BUCKET_ID })
  });
  if (!res.ok) throw new Error('b2_upload_url_failed');
  const data = await res.json();
  return { url: data.uploadUrl, token: data.authorizationToken };
}

/* Uploads bytes to the bucket. `name` is the key inside the bucket. */
export async function uploadFile(env, { name, bytes, contentType }) {
  const u = await uploadUrl(env);
  const sha1 = hex(await crypto.subtle.digest('SHA-1', bytes));
  const res = await fetch(u.url, {
    method: 'POST',
    headers: {
      authorization: u.token,
      'x-bz-file-name': encodeURIComponent(name),
      'x-bz-content-sha1': sha1,
      'x-bz-info-b2-cache-control': 'public, max-age=31536000, immutable',
      'content-type': contentType || 'application/octet-stream',
      'content-length': String(bytes.byteLength)
    },
    body: bytes
  });
  if (!res.ok) throw new Error('b2_upload_failed_' + res.status);
  const data = await res.json();
  return { fileId: data.fileId, fileName: data.fileName, size: data.contentLength };
}

export async function deleteFile(env, { name, fileId }) {
  const a = await authorize(env);
  const res = await fetch(`${a.apiUrl}/b2api/v3/b2_delete_file_version`, {
    method: 'POST',
    headers: { authorization: a.token, 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: name, fileId })
  });
  if (!res.ok && res.status !== 404) throw new Error('b2_delete_failed_' + res.status);
  return true;
}

export async function downloadFile(env, name) {
  const a = await authorize(env);
  const res = await fetch(`${a.downloadUrl}/file/${encodeURIComponent(env.B2_BUCKET_NAME)}/${name.split('/').map(encodeURIComponent).join('/')}`, {
    headers: { authorization: a.token }
  });
  if (!res.ok) throw new Error('b2_download_failed_' + res.status);
  return new Uint8Array(await res.arrayBuffer());
}

/* Deletes need the fileId; when a row lost it, look the name up once. */
export async function findFileId(env, name) {
  const a = await authorize(env);
  const url = new URL(`${a.apiUrl}/b2api/v3/b2_list_file_names`);
  url.searchParams.set('bucketId', env.B2_BUCKET_ID);
  url.searchParams.set('startFileName', name);
  url.searchParams.set('maxFileCount', '1');
  const res = await fetch(url.toString(), { headers: { authorization: a.token } });
  if (!res.ok) return null;
  const data = await res.json();
  const hit = (data.files || [])[0];
  return hit && hit.fileName === name ? hit.fileId : null;
}
