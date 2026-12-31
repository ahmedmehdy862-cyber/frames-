/* FRAMEO — storage adapter.
   One seam, two drivers:
     STORAGE_DRIVER=github  images committed into this repo under assets/uploads/ (default)
     STORAGE_DRIVER=b2      images in a Backblaze B2 bucket (the upgrade path)
   Nothing above this file knows which one is in use. */
import * as b2 from './b2.js';

const MIME = {
  png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', jpg: 'image/jpeg'
};

/* fonts a creator can upload for a frame. woff2 is the one to prefer: a full
   Arabic ttf is 400KB-2MB, the same face as woff2 is usually under 200KB, and a
   frame link has to carry it to every visitor who opens it. */
const FONT_MIME = {
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf'
};
/* the @font-face format() keyword for each extension */
export const FONT_FORMAT = {
  woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype'
};

export const driverName = (env) => String(env.STORAGE_DRIVER || 'github').toLowerCase();

export function capabilities(env) {
  const d = driverName(env);
  return {
    driver: d,
    /* The browser sends base64 for GitHub. R2 and B2 receive binary bodies. */
    encoding: d === 'github' ? 'base64' : 'binary',
    /* Keep repository blobs small; object storage has a larger upload allowance. */
    maxBytes: d === 'github' ? 5 * 1024 * 1024 : 20 * 1024 * 1024,
    allowed: Object.keys(MIME)
  };
}

export function publicUrl(env, path) {
  if (driverName(env) === 'github' || driverName(env) === 'r2') return '/' + path;
  const base = String(env.B2_PUBLIC_BASE || '').replace(/\/$/, '');
  return base + '/' + path;
}

function keyFor(env, ext) {
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
  return (driverName(env) === 'b2' ? 'frames/' : 'assets/uploads/') + id + '.' + ext;
}

function assertDriver(env) {
  const driver = driverName(env);
  if (!['github', 'b2', 'r2'].includes(driver)) throw new Error('storage_driver_unsupported');
  if (driver === 'r2' && !env.FRAMEO_BUCKET) throw new Error('r2_not_configured');
  return driver;
}

export async function putImage(env, { bytes, ext, contentType }) {
  const driver = assertDriver(env);
  const e = String(ext || '').toLowerCase();
  if (!MIME[e]) throw new Error('unsupported_type');
  const path = keyFor(env, e);
  /* The extension is allow-listed above; never let the caller choose the served MIME type. */
  const type = MIME[e];

  if (driver === 'github') {
    const sha = await commitFile(env, path, bytes, `frame image ${path}`);
    return { path, url: publicUrl(env, path), fileId: sha };
  }
  if (driver === 'r2') {
    const object = await env.FRAMEO_BUCKET.put(path, bytes, {
      httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' }
    });
    return { path, url: publicUrl(env, path), fileId: object && object.etag || null };
  }
  const out = await b2.uploadFile(env, { name: path, bytes, contentType: type });
  return { path, url: publicUrl(env, path), fileId: out.fileId };
}

export function fontCapabilities(env) {
  const d = driverName(env);
  return {
    driver: d,
    encoding: d === 'github' ? 'base64' : 'binary',
    /* github commits the file into the repo, so keep it small enough that a
       frame link stays quick; b2 has no such pressure */
    maxBytes: d === 'github' ? 4 * 1024 * 1024 : 20 * 1024 * 1024,
    allowed: Object.keys(FONT_MIME)
  };
}

export async function putFont(env, { bytes, ext }) {
  const driver = assertDriver(env);
  const e = String(ext || '').toLowerCase();
  if (!FONT_MIME[e]) throw new Error('unsupported_type');
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
  const path = (driver === 'b2' ? 'fonts/' : 'assets/uploads/') + id + '.' + e;
  if (driver === 'github') {
    const sha = await commitFile(env, path, bytes, 'frame font ' + path);
    return { path, url: publicUrl(env, path), fileId: sha, format: FONT_FORMAT[e], contentType: FONT_MIME[e] };
  }
  if (driver === 'r2') {
    const object = await env.FRAMEO_BUCKET.put(path, bytes, {
      httpMetadata: { contentType: FONT_MIME[e], cacheControl: 'public, max-age=31536000, immutable' }
    });
    return { path, url: publicUrl(env, path), fileId: object && object.etag || null, format: FONT_FORMAT[e], contentType: FONT_MIME[e] };
  }
  const out = await b2.uploadFile(env, { name: path, bytes, contentType: FONT_MIME[e] });
  return { path, url: publicUrl(env, path), fileId: out.fileId, format: FONT_FORMAT[e], contentType: FONT_MIME[e] };
}

export async function deleteFont(env, { path, fileId }) {
  if (!path) return false;
  if (path.startsWith('assets/uploads/') && env.FRAMEO_BUCKET) {
    const object = await env.FRAMEO_BUCKET.get(path);
    if (object) { await env.FRAMEO_BUCKET.delete(path); return true; }
  }
  const driver = assertDriver(env);
  if (driver === 'github') {
    if (!path.startsWith('assets/uploads/')) return false;
    await removeFile(env, path);
    return true;
  }
  if (driver === 'r2') {
    if (!path.startsWith('assets/uploads/')) return false;
    const object = await env.FRAMEO_BUCKET.get(path);
    if (object) { await env.FRAMEO_BUCKET.delete(path); return true; }
    /* A bucket migration leaves older GitHub-backed files readable and removable. */
    if (path.startsWith('assets/uploads/') && env.GITHUB_TOKEN && env.GITHUB_REPO) {
      await removeFile(env, path);
      return true;
    }
    return false;
  }
  const id = fileId || (await b2.findFileId(env, path));
  if (!id) return false;
  await b2.deleteFile(env, { name: path, fileId: id });
  return true;
}

/* Is there a smaller copy of this stored image next to it, e.g.
   <uuid>-640.webp beside <uuid>.webp? Returns the path or ''. Cached at the edge
   for five minutes so a list of frames does not hammer GitHub. */
export async function siblingVariant(env, image, suffix) {
  if (!image) return '';
  const p = String(image);
  if (/^(https?:|data:|\/)/.test(p)) return '';
  const m = /^(.*)\.(webp|png|jpe?g)$/i.exec(p);
  if (!m) return '';
  const candidate = m[1] + suffix + '.' + m[2];
  if (driverName(env) !== 'github' || !env.GITHUB_REPO) return '';
  try {
    const raw = 'https://raw.githubusercontent.com/' + env.GITHUB_REPO + '/' + (env.GITHUB_BRANCH || 'main') + '/' + candidate;
    const res = await fetch(raw, {
      method: 'HEAD',
      cf: {
        cacheEverything: true,
        cacheTtlByStatus: { '200-299': 300, '404': -1, '500-599': -1 }
      }
    });
    return res.ok ? candidate : '';
  } catch (e) { return ''; }
}

export const isFontPath = (p) => /\.(woff2|woff|ttf|otf)$/i.test(String(p || ''));
export const fontContentType = (p) => FONT_MIME[String(p || '').split('.').pop().toLowerCase()] || 'application/octet-stream';

export async function deleteImage(env, { path, fileId }) {
  if (!path) return false;
  /* seed frames live in the repo under assets/frames and are not ours to delete */
  if (path.startsWith('assets/frames/')) return false;
  if (path.startsWith('assets/uploads/') && env.FRAMEO_BUCKET) {
    const object = await env.FRAMEO_BUCKET.get(path);
    if (object) { await env.FRAMEO_BUCKET.delete(path); return true; }
  }
  const driver = assertDriver(env);
  if (driver === 'github') {
    if (!path.startsWith('assets/uploads/')) return false;
    await removeFile(env, path);
    return true;
  }
  if (driver === 'r2') {
    if (!path.startsWith('assets/uploads/')) return false;
    const object = await env.FRAMEO_BUCKET.get(path);
    if (object) { await env.FRAMEO_BUCKET.delete(path); return true; }
    if (env.GITHUB_TOKEN && env.GITHUB_REPO) { await removeFile(env, path); return true; }
    return false;
  }
  const id = fileId || (await b2.findFileId(env, path));
  if (!id) return false;
  await b2.deleteFile(env, { name: path, fileId: id });
  return true;
}

export async function copyImage(env, { path }) {
  if (!path) throw new Error('missing_path');
  const ext = String(path).split('.').pop().toLowerCase();
  if (!MIME[ext]) throw new Error('unsupported_type');
  let bytes;
  const driver = assertDriver(env);
  if (driver === 'github') {
    const raw = 'https://raw.githubusercontent.com/' + env.GITHUB_REPO + '/' + (env.GITHUB_BRANCH || 'main') + '/' + path;
    const res = await fetch(raw);
    if (!res.ok) throw new Error('copy_source_failed');
    bytes = new Uint8Array(await res.arrayBuffer());
  } else if (driver === 'b2') {
    bytes = await b2.downloadFile(env, path);
  } else {
    const object = await env.FRAMEO_BUCKET.get(path);
    if (object) bytes = new Uint8Array(await object.arrayBuffer());
    else if (env.GITHUB_REPO) {
      const raw = 'https://raw.githubusercontent.com/' + env.GITHUB_REPO + '/' + (env.GITHUB_BRANCH || 'main') + '/' + path;
      const res = await fetch(raw);
      if (!res.ok) throw new Error('copy_source_failed');
      bytes = new Uint8Array(await res.arrayBuffer());
    } else throw new Error('copy_source_failed');
  }
  if (bytes.byteLength > capabilities(env).maxBytes) throw new Error('payload_too_large');
  return putImage(env, { bytes, ext, contentType: MIME[ext] });
}

/* ---------- github driver: one atomic commit per file ---------- */
async function gh(env, path, init = {}) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) throw new Error('github_not_configured');
  const res = await fetch('https://api.github.com/repos/' + env.GITHUB_REPO + path, {
    ...init,
    headers: {
      authorization: 'Bearer ' + env.GITHUB_TOKEN,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'content-type': 'application/json',
      'user-agent': 'frameo-pages'
    }
  });
  if (!res.ok) throw new Error('github_' + res.status);
  return res.json();
}

const toBase64 = (bytes) => {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
};

/* Moving a branch is a compare-and-swap: if another commit lands between reading the head and
   the ref update, GitHub answers 422 and this write is lost. One PSD import fires six uploads in
   a row, so a lost write is the normal case, not the rare one. Retry the whole commit against
   the new head instead of failing the upload. */
/* GitHub is upstream of us: a 5xx, a 429, a dropped connection or a ref that moved
   under a parallel write are all things to retry, not things to fail a save over.
   Only these are retried; anything else (401, 403, 404) is a real answer and goes
   straight back to the caller. */
const RETRYABLE = /^github_(409|422|429|500|502|503|504)$/;
const transient = (e) => {
  const m = String((e && e.message) || '');
  return RETRYABLE.test(m) || /fetch failed|network|terminated|aborted|timeout/i.test(m);
};

async function withRetry(fn, attempts = 5) {
  let last = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!transient(e)) throw e;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw last;
}

async function commitTree(env, entry, message) {
  const branch = env.GITHUB_BRANCH || 'main';
  return withRetry(async () => {
      const ref = await gh(env, '/git/ref/heads/' + branch);
      const head = ref.object.sha;
      const base = await gh(env, '/git/commits/' + head);
      const tree = await gh(env, '/git/trees', {
        method: 'POST',
        body: JSON.stringify({ base_tree: base.tree.sha, tree: [entry] })
      });
      const commit = await gh(env, '/git/commits', {
        method: 'POST',
        body: JSON.stringify({ message, tree: tree.sha, parents: [head] })
      });
      await gh(env, '/git/refs/heads/' + branch, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
      return commit.sha;
  });
}

async function commitFile(env, path, bytes, message) {
  const content = toBase64(bytes);
  const blob = await withRetry(() => gh(env, '/git/blobs', { method: 'POST', body: JSON.stringify({ content, encoding: 'base64' }) }));
  return commitTree(env, { path, mode: '100644', type: 'blob', sha: blob.sha }, message);
}

async function removeFile(env, path) {
  return commitTree(env, { path, mode: '100644', type: 'blob', sha: null }, 'remove frame image ' + path);
}
