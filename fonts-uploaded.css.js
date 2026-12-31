/* GET /fonts-uploaded.css — one @font-face per uploaded font.
   A <link> in the editor page means a frame set in an uploaded font has the rule
   in place before fabric draws, for the visitor as well as the owner, with no
   JavaScript step in between. Short cache so a new upload is live in a minute. */
import { all } from './_lib/db.js';
import { publicUrl } from './_lib/storage.js';

const safe = (v) => String(v || '').replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 60);

export async function onRequestGet({ env }) {
  let rows = [];
  if (env.DB) {
    try { rows = await all(env, 'select id,family,path,format from fonts order by created_at asc'); }
    catch (e) { rows = []; }
  }
  const rules = rows
    .filter((r) => r && r.family && r.path)
    .map((r) => {
      const family = safe(r.family);
      const src = publicUrl(env, String(r.path));
      const fmt = String(r.format || 'woff2').replace(/[^a-z0-9]/gi, '');
      /* 100 900 on one file: a static face has no second weight, and a range stops
         the browser from faking bold on it */
      return "@font-face{font-family:'" + family + "';src:url('" + src + "') format('" + fmt +
        "');font-weight:100 900;font-style:normal;font-display:swap}";
    });
  return new Response('/* FRAMEO — fonts uploaded by creators */\n' + rules.join('\n') + '\n', {
    headers: {
      'content-type': 'text/css; charset=utf-8',
      'cache-control': 'public, max-age=60'
    }
  });
}
