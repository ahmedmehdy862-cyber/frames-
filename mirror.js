/* FRAMEO — keeps config/frames.json in the repo in sync with D1.
   Two jobs: the static fallback is never stale, and the public frame list has a
   copy in git, so losing the database is not losing the frames.
   Unlisted frames are deliberately left out: their id is the secret. */
import { driverName } from './storage.js';

const editorFrame = (row, resolve) => {
  let c = {};
  try { c = row.config ? JSON.parse(row.config) : {}; } catch (e) { c = {}; }
  const stickers = Array.isArray(c.stickers)
    ? c.stickers.map((s) => ({ ...s, imageUrl: resolve(s.image) }))
    : undefined;
  /* الإطار اللي بطبقات لازم يفضل بطبقاته في النسخة اللي في الريبو، وإلا النسخة
     الاحتياطية ترجّعه إطارًا مسطحًا لو قاعدة البيانات ضاعت. */
  const layers = Array.isArray(c.layers)
    ? c.layers.map((l) => ({ ...l, asset: resolve(l.asset) }))
    : undefined;
  return {
    id: row.id,
    name: row.name,
    visibility: 'public',
    imagePath: row.image_path,
    image: row.image_url || resolve(row.image_path),
    canvasWidth: c.canvasWidth,
    canvasHeight: c.canvasHeight,
    photoArea: c.photoArea,
    textColors: c.textColors,
    colorPolicy: c.colorPolicy,
    textSizePolicy: c.textSizePolicy,
    text: c.text,
    stickers,
    layers,
    layerOrder: c.layerOrder,
    layerHidden: c.layerHidden,
    layerLocked: c.layerLocked
  };
};

async function gh(env, path, init = {}) {
  return fetch('https://api.github.com/repos/' + env.GITHUB_REPO + path, {
    ...init,
    headers: {
      authorization: 'Bearer ' + env.GITHUB_TOKEN,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'frameo-pages',
      ...(init.body ? { 'content-type': 'application/json' } : {})
    }
  });
}

async function currentJson(env, path) {
  const res = await gh(env, '/contents/' + path + '?ref=' + (env.GITHUB_BRANCH || 'main'), {
    headers: { accept: 'application/vnd.github.raw' }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('github_' + res.status);
  return res.text();
}

async function commit(env, path, bytes, message) {
  const branch = env.GITHUB_BRANCH || 'main';
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const blob = await (await gh(env, '/git/blobs', { method: 'POST', body: JSON.stringify({ content: btoa(bin), encoding: 'base64' }) })).json();
  const ref = await (await gh(env, '/git/ref/heads/' + branch)).json();
  const head = ref.object.sha;
  const base = await (await gh(env, '/git/commits/' + head)).json();
  const tree = await (await gh(env, '/git/trees', {
    method: 'POST',
    body: JSON.stringify({ base_tree: base.tree.sha, tree: [{ path, mode: '100644', type: 'blob', sha: blob.sha }] })
  })).json();
  const done = await (await gh(env, '/git/commits', {
    method: 'POST',
    body: JSON.stringify({ message, tree: tree.sha, parents: [head] })
  })).json();
  await gh(env, '/git/refs/heads/' + branch, { method: 'PATCH', body: JSON.stringify({ sha: done.sha, force: false }) });
  return done.sha;
}

/* Best effort: a failed mirror must never fail the save. */
export async function mirrorPublicFrames(env, rows) {
  if (driverName(env) !== 'github') return { skipped: 'driver' };
  try {
    const resolve = (p) => {
      if (!p) return '';
      return /^(https?:|data:|assets\/|\.\/|\/)/.test(String(p)) ? String(p) : '/' + p;
    };
    const list = rows.map((r) => editorFrame(r, resolve));
    const text = JSON.stringify(list, null, 2) + '\n';
    const path = 'config/frames.json';
    const now = await currentJson(env, path);
    if (now && now.trim() === text.trim()) return { changed: false };
    await commit(env, path, new TextEncoder().encode(text), 'frames: sync config/frames.json');
    return { changed: true, count: list.length };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}
