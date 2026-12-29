/* FRAMEO — thin D1 helpers */
export const stmt = (env, sql, params = []) => env.DB.prepare(sql).bind(...params);
export const all = async (env, sql, params = []) => ((await stmt(env, sql, params).all()).results) || [];
export const first = async (env, sql, params = []) => (await stmt(env, sql, params).first()) || null;
export const run = async (env, sql, params = []) => stmt(env, sql, params).run();
export const now = () => new Date().toISOString();
