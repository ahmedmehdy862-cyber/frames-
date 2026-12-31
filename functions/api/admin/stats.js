/* GET /api/admin/stats?days=7 — the owner's numbers, straight from D1.
   Nothing here is estimated or filled in: if the table is empty the answer is
   zeros with `empty: true`, so the panel can say "no data yet" honestly. */
import { json, fail } from '../../_lib/http.js';
import { all } from '../../_lib/db.js';

const DAY = 86400000;

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const url = new URL(request.url);
  const days = Math.min(90, Math.max(1, +(url.searchParams.get('days') || 7)));
  const since = new Date(Date.now() - (days - 1) * DAY).toISOString().slice(0, 10) + 'T00:00:00.000Z';

  let queryFailed = false;
  const q = async (sql, params) => {
    try { return await all(env, sql, params); }
    catch (_) { queryFailed = true; return []; }
  };

  const totals = await q(
    `select sum(case when kind = 'view' then 1 else 0 end) as views,
            count(distinct case when kind = 'view' then visitor end) as visitors,
            sum(case when kind = 'frame_open' then 1 else 0 end) as frame_opens,
            sum(case when kind = 'export' then 1 else 0 end) as exports
       from page_events where ts >= ?`, [since]);

  const byDay = await q(
    `select substr(ts, 1, 10) as day, count(*) as views, count(distinct visitor) as visitors
       from page_events where ts >= ? and kind = 'view' group by day order by day asc`, [since]);

  const topPages = await q(
    `select path, count(*) as views, count(distinct visitor) as visitors
       from page_events where ts >= ? and kind = 'view' group by path order by views desc limit 10`, [since]);

  const referrers = await q(
    `select case when referrer = '' or referrer is null then '(مباشر)' else referrer end as referrer,
            count(*) as views
       from page_events where ts >= ? and kind = 'view' group by referrer order by views desc limit 10`, [since]);

  const topFrames = await q(
    `select f.id as frame_id, f.name,
            sum(case when e.kind = 'frame_open' then 1 else 0 end) as opens,
            sum(case when e.kind = 'export' then 1 else 0 end) as exports,
            count(distinct case when e.kind = 'frame_open' then e.visitor end) as daily_visitors
       from frames f left join page_events e on e.frame_id = f.id and e.ts >= ? and e.kind in ('frame_open','export')
      group by f.id order by opens desc, exports desc, f.name asc limit 100`, [since]);

  /* A missing events table used to look exactly like a real zero. Surface it. */
  if (queryFailed) return fail('stats_storage_unavailable', 503);

  const t = (totals[0] || {});
  const views = Number(t.views || 0);
  return json({
    days,
    since,
    tracking_enabled: Boolean(env.STATS_SALT),
    totals: {
      views,
      visitors: Number(t.visitors || 0),
      frame_opens: Number(t.frame_opens || 0),
      exports: Number(t.exports || 0),
      /* exports per frame opened, the one ratio that says the tool actually finished the job */
      export_rate: Number(t.frame_opens || 0) ? Math.round((Number(t.exports || 0) / Number(t.frame_opens)) * 100) : null
    },
    by_day: byDay.map(r => ({ day: r.day, views: Number(r.views), visitors: Number(r.visitors) })),
    top_pages: topPages.map(r => ({ path: r.path, views: Number(r.views), visitors: Number(r.visitors) })),
    referrers: referrers.map(r => ({ referrer: r.referrer, views: Number(r.views) })),
    top_frames: topFrames.map(r => ({ frame_id: r.frame_id, name: r.name, opens: Number(r.opens), exports: Number(r.exports), daily_visitors: Number(r.daily_visitors) })),
    empty: views === 0
  }, 200, { 'cache-control': 'private, max-age=300' });
}
