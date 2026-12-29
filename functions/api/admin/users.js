/* GET  /api/admin/users — every account.
   POST /api/admin/users — create | set_role | set_active | reset_password | delete
   The /api/admin/_middleware.js in front of this has already proven the caller is
   an admin, so `data.admin` is trustworthy here. Guard rails that matter:
   you cannot demote, disable or delete yourself, and the last active admin can
   never be removed. */

import { json, fail, readJson } from '../../_lib/http.js';
import { all, first, run, now } from '../../_lib/db.js';
import { hashPassword, passwordProblem } from '../../_lib/passwords.js';

const ROLES = ['viewer', 'creator', 'admin'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

const shape = (r) => ({
  id: r.id,
  email: r.email,
  display_name: r.display_name || '',
  role: r.role,
  status: r.status,
  active: r.status === 'active',
  email_verified: !!r.email_verified_at,
  created_at: r.created_at
});

const listUsers = (env) => all(
  env,
  `select id, email, display_name, role, status, email_verified_at, created_at
     from users order by created_at asc`
);

const one = (env, id) => first(
  env,
  'select id, email, display_name, role, status, email_verified_at, created_at from users where id = ?',
  [id]
);

/* active admins other than this account */
const otherAdmins = async (env, id) => {
  const row = await first(
    env,
    "select count(*) as n from users where role = 'admin' and status = 'active' and id != ?",
    [id]
  );
  return row ? row.n : 0;
};

export async function onRequestGet({ env, data }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const rows = await listUsers(env);
  return json({ users: rows.map(shape), roles: ROLES, me: data.admin.id });
}

export async function onRequestPost({ request, env, data }) {
  if (!env.DB) return fail('db_not_configured', 500);
  const body = await readJson(request);
  if (!body) return fail('bad_request', 400);
  const action = clip(body.action, 40);
  const me = data.admin.id;
  const stamp = now();

  if (action === 'create') {
    const email = clip(body.email, 200).toLowerCase();
    const display_name = clip(body.display_name, 80);
    const password = String(body.password || '');
    const role = clip(body.role, 20) || 'viewer';
    if (!EMAIL.test(email)) return fail('invalid_email', 400);
    if (!ROLES.includes(role)) return fail('invalid_role', 400);
    const problem = passwordProblem(password);
    if (problem) return fail(problem, 400);
    if (await first(env, 'select id from users where email = ?', [email])) return fail('email_taken', 409);
    const id = 'usr_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    const hash = await hashPassword(password);
    await run(
      env,
      `insert into users (id, email, password_hash, display_name, role, status, email_verified_at, created_at, updated_at)
       values (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      [id, email, hash, display_name, role, stamp, stamp, stamp]
    );
    return json({ ok: true, user: shape(await one(env, id)), users: (await listUsers(env)).map(shape), roles: ROLES, me }, 201);
  }

  const id = clip(body.id, 60);
  const target = id ? await first(env, 'select id, email, role, status from users where id = ?', [id]) : null;
  if (!target) return fail('not_found', 404);
  const self = target.id === me;

  if (action === 'set_role') {
    const role = clip(body.role, 20);
    if (!ROLES.includes(role)) return fail('invalid_role', 400);
    if (self) return fail('cannot_change_own_role', 400);
    if (target.role === 'admin' && role !== 'admin' && (await otherAdmins(env, target.id)) === 0) return fail('last_admin', 400);
    await run(env, 'update users set role = ?, updated_at = ? where id = ?', [role, stamp, target.id]);
  } else if (action === 'set_active') {
    const active = body.active !== false;
    if (self && !active) return fail('cannot_disable_self', 400);
    if (!active && target.role === 'admin' && (await otherAdmins(env, target.id)) === 0) return fail('last_admin', 400);
    await run(env, 'update users set status = ?, updated_at = ? where id = ?', [active ? 'active' : 'suspended', stamp, target.id]);
    if (!active) await run(env, 'update sessions set revoked_at = ? where user_id = ? and revoked_at is null', [stamp, target.id]);
  } else if (action === 'reset_password') {
    const password = String(body.password || '');
    const problem = passwordProblem(password);
    if (problem) return fail(problem, 400);
    const hash = await hashPassword(password);
    await run(env, 'update users set password_hash = ?, updated_at = ? where id = ?', [hash, stamp, target.id]);
    if (!self) await run(env, 'update sessions set revoked_at = ? where user_id = ? and revoked_at is null', [stamp, target.id]);
  } else if (action === 'delete') {
    if (self) return fail('cannot_delete_self', 400);
    if (target.role === 'admin' && (await otherAdmins(env, target.id)) === 0) return fail('last_admin', 400);
    await run(env, 'delete from sessions where user_id = ?', [target.id]);
    await run(env, 'delete from email_tokens where user_id = ?', [target.id]);
    await run(env, 'delete from creator_requests where user_id = ?', [target.id]);
    await run(env, 'delete from users where id = ?', [target.id]);
  } else {
    return fail('unknown_action', 400);
  }

  return json({ ok: true, users: (await listUsers(env)).map(shape), roles: ROLES, me });
}
