// Integration test for the Supabase migration, run on PGlite (Postgres 17).
// Usage: npm run test:db   (no Docker or Supabase account needed)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2] || join(process.cwd(), 'supabase', 'migrations')
const db = new PGlite()

let pass = 0, fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name) }
  else { fail++; console.log('  ✗', name, extra) }
}

// ---------- Supabase stand-in: roles, auth schema, auth.uid()/auth.jwt() ----------
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant execute on function auth.jwt(), auth.uid() to anon, authenticated;
`)

for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(join(dir, f), 'utf8'))
  console.log('applied', f)
}
// Idempotency: re-run the main migration.
await db.exec(readFileSync(join(dir, readdirSync(dir).sort()[0]), 'utf8'))
console.log('re-applied main migration (idempotent)\n')

// ---------- helpers ----------
async function as(role, claims, sql, params = [], headers = null) {
  await db.exec('reset role')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims ? JSON.stringify(claims) : ''])
  await db.query(`select set_config('request.headers', $1, false)`, [headers ? JSON.stringify(headers) : ''])
  await db.exec(`set role ${role}`)
  try {
    const r = await db.query(sql, params)
    return { rows: r.rows, error: null }
  } catch (e) {
    return { rows: null, error: e }
  } finally {
    await db.exec('reset role')
  }
}
const anon = (sql, p, h) => as('anon', null, sql, p, h)
const user = (u) => (sql, p) => as('authenticated', { sub: u.id, email: u.email, role: 'authenticated' }, sql, p)
async function signUp(email) {
  const r = await db.query('insert into auth.users (email) values ($1) returning id, email', [email])
  return r.rows[0]
}
const errMsg = (r) => r.error?.message
const REASON = 'I would love to see the collection early.'

// ---------- anonymous visitor ----------
console.log('Anonymous visitor')
let r = await anon(`select public.submit_access_request($1,$2,$3) as res`, ['  Ada   Lovelace ', '  ADA@Example.COM ', REASON], { 'cf-connecting-ip': '1.1.1.1' })
ok(r.rows?.[0].res === 'received', 'can submit a request', errMsg(r))
const stored = (await db.query(`select * from public.access_requests`)).rows
ok(stored.length === 1 && stored[0].email === 'ada@example.com' && stored[0].full_name === 'Ada Lovelace' && stored[0].status === 'pending',
  'email normalized, name cleaned, status pending')
ok(stored[0].ip_hash && !stored[0].ip_hash.includes('1.1.1.1'), 'IP stored only as a hash')

r = await anon(`select public.submit_access_request($1,$2,$3) as res`, ['Ada Lovelace', 'ada@example.com', REASON], { 'cf-connecting-ip': '1.1.1.2' })
ok(r.rows?.[0].res === 'received' && (await db.query(`select count(*)::int c from public.access_requests`)).rows[0].c === 1,
  'duplicate pending request: same response, no new row')

for (const [args, key] of [
  [['Ada', 'not-an-email', REASON], 'invalid_email'],
  [['A', 'a@b.co', REASON], 'invalid_name'],
  [['Ada L', 'a@b.co', 'too short'], 'invalid_reason'],
]) {
  r = await anon(`select public.submit_access_request($1,$2,$3)`, args)
  ok(errMsg(r) === key, `rejects bad input with '${key}'`, errMsg(r))
}

for (const t of ['access_requests', 'approved_emails', 'user_profiles', 'admin_users', 'private_content']) {
  r = await anon(`select * from public.${t}`)
  ok(r.error && /permission denied/.test(errMsg(r)), `cannot read ${t}`, errMsg(r))
}
r = await anon(`insert into public.access_requests (full_name,email,reason) values ('X Y','x@y.co','${REASON}')`)
ok(r.error, 'cannot insert into access_requests directly')
r = await anon(`insert into public.approved_emails (email) values ('x@y.co')`)
ok(r.error, 'cannot insert into approved_emails')
for (const fn of ['public.admin_get_stats()', 'public.get_my_access_status()', "public.admin_grant_access('x@y.co')"]) {
  r = await anon(`select ${fn}`)
  ok(r.error && /permission denied/.test(errMsg(r)), `cannot call ${fn}`, errMsg(r))
}

// IP rate limit: 5/hour per IP
let limited = null
for (let i = 0; i < 6; i++) {
  r = await anon(`select public.submit_access_request($1,$2,$3) as res`, ['Spam Bot', `spam${i}@example.com`, REASON], { 'cf-connecting-ip': '9.9.9.9' })
  if (r.error) { limited = { i, msg: errMsg(r) }; break }
}
ok(limited?.i === 5 && limited.msg === 'rate_limited', 'rate-limits the 6th request from one IP within an hour', JSON.stringify(limited))

// ---------- signed-in, not-yet-approved user ----------
console.log('\nSigned-in user (pending)')
const ada = await signUp('Ada@Example.com')
const asAda = user({ id: ada.id, email: 'Ada@Example.com' })
const prof = (await db.query(`select * from public.user_profiles where id = $1`, [ada.id])).rows[0]
ok(prof && prof.email === 'ada@example.com' && prof.full_name === 'Ada Lovelace', 'profile auto-created with name from request')

r = await asAda(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'pending', "status is 'pending'", errMsg(r) || r.rows?.[0].s)
r = await asAda(`select email from public.access_requests`)
ok(r.rows?.length === 1 && r.rows[0].email === 'ada@example.com', 'sees only own request (not the 5 others)', JSON.stringify(r.rows))
r = await asAda(`select * from public.private_content`)
ok(r.rows?.length === 0, 'cannot see private content', errMsg(r))
r = await asAda(`update public.access_requests set status='approved'`)
ok(r.error && /permission denied/.test(errMsg(r)), 'cannot update own request status', errMsg(r))
r = await asAda(`insert into public.approved_emails (email) values ('ada@example.com')`)
ok(r.error, 'cannot insert self into approved_emails')
r = await asAda(`insert into public.admin_users (email) values ('ada@example.com')`)
ok(r.error, 'cannot make self admin')
const adaReqId = (await db.query(`select id from public.access_requests where email='ada@example.com'`)).rows[0].id
r = await asAda(`select public.admin_approve_request($1)`, [adaReqId])
ok(errMsg(r) === 'not_authorized', 'cannot call admin_approve_request on self', errMsg(r))
r = await asAda(`select public.admin_get_stats()`)
ok(errMsg(r) === 'not_authorized', 'cannot read admin stats', errMsg(r))
r = await asAda(`select * from public.admin_users`)
ok(r.rows?.length === 0, 'admin list hidden')
r = await asAda(`update public.user_profiles set full_name='Countess Ada' where id=$1 returning full_name`, [ada.id])
ok(r.rows?.[0]?.full_name === 'Countess Ada', 'can update own full_name', errMsg(r))
r = await asAda(`update public.user_profiles set email='evil@x.co' where id=$1`, [ada.id])
ok(r.error && /permission denied/.test(errMsg(r)), 'cannot change own profile email', errMsg(r))
r = await asAda(`select public.touch_my_profile()`)
ok(!r.error, 'touch_my_profile works', errMsg(r))

// ---------- admin ----------
console.log('\nAdmin')
await db.query(`insert into public.admin_users (email) values ('boss@example.com')`)
const boss = await signUp('boss@example.com')
ok((await db.query(`select user_id from public.admin_users`)).rows[0].user_id === boss.id, 'admin row linked to auth user on sign-up')
const asBoss = user(boss)
r = await asBoss(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'admin', "status is 'admin'")
r = await asBoss(`select public.admin_get_stats() s`)
ok(r.rows?.[0].s.total === 6 && r.rows[0].s.pending === 6, 'stats: total 6, pending 6', JSON.stringify(r.rows?.[0]?.s))
r = await asBoss(`select count(*)::int c from public.access_requests`)
ok(r.rows?.[0].c === 6, 'admin sees all requests')
r = await asBoss(`update public.access_requests set status='approved'`)
ok(r.error, 'even admin cannot bypass functions with raw UPDATE')

r = await asBoss(`select public.admin_approve_request($1, 'welcome')`, [adaReqId])
ok(!r.error, 'admin approves Ada', errMsg(r))
r = await asBoss(`select public.admin_approve_request($1)`, [adaReqId])
ok(errMsg(r) === 'invalid_state', 'approving twice -> invalid_state', errMsg(r))
r = await asAda(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'approved', "Ada now 'approved'")
r = await asAda(`select slug from public.private_content order by sort_order`)
ok(r.rows?.length === 3, 'Ada can read published private content', errMsg(r))
r = await anon(`select public.submit_access_request($1,$2,$3) as res`, ['Ada L', 'ada@example.com', REASON], { 'cf-connecting-ip': '1.1.1.3' })
ok(r.rows?.[0].res === 'received' && (await db.query(`select count(*)::int c from public.access_requests where email='ada@example.com'`)).rows[0].c === 1,
  'approved email re-requesting: same response, no new row')

// Draft content visible to admin only
await db.query(`insert into public.private_content (slug,title,published) values ('draft-note','Draft',false)`)
r = await asAda(`select count(*)::int c from public.private_content`)
ok(r.rows?.[0].c === 3, 'members do not see drafts')
r = await asBoss(`select count(*)::int c from public.private_content`)
ok(r.rows?.[0].c === 4, 'admin sees drafts')

// Revoke
r = await asBoss(`select public.admin_revoke_access('ADA@example.com', 'left')`)
ok(!r.error, 'admin revokes Ada', errMsg(r))
r = await asAda(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'revoked', "Ada now 'revoked'")
r = await asAda(`select * from public.private_content`)
ok(r.rows?.length === 0, 'revoked user loses content immediately (RLS)')
r = await asBoss(`select public.admin_revoke_access('boss@example.com')`)
ok(errMsg(r) === 'cannot_revoke_admin', 'cannot revoke an admin', errMsg(r))
r = await asBoss(`select public.admin_revoke_access('nobody@example.com')`)
ok(errMsg(r) === 'not_found', 'revoking unknown email -> not_found', errMsg(r))

// Restore via grant
r = await asBoss(`select public.admin_grant_access('ada@example.com')`)
ok(!r.error, 'admin restores Ada', errMsg(r))
r = await asAda(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'approved', "Ada 'approved' again")
r = await asBoss(`select public.admin_grant_access('  Guest@Example.com ', 'Grace Guest')`)
ok(!r.error, 'admin grants access directly to a new email', errMsg(r))
const grace = await signUp('guest@example.com')
r = await user(grace)(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'approved', 'directly granted user is approved on first sign-in')

// Reject
const spamReq = (await db.query(`select id from public.access_requests where email='spam0@example.com'`)).rows[0].id
r = await asBoss(`select public.admin_reject_request($1, 'no')`, [spamReq])
ok(!r.error, 'admin rejects a request', errMsg(r))
r = await asBoss(`select public.admin_reject_request($1)`, [spamReq])
ok(errMsg(r) === 'invalid_state', 'rejecting twice -> invalid_state')
const spam = await signUp('spam0@example.com')
r = await user(spam)(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'rejected', "rejected user sees 'rejected'")
r = await user(spam)(`select * from public.private_content`)
ok(r.rows?.length === 0, 'rejected user cannot read content')
r = await anon(`select public.submit_access_request($1,$2,$3) as res`, ['Spam Bot', 'spam0@example.com', REASON], { 'cf-connecting-ip': '7.7.7.7' })
ok(r.rows?.[0].res === 'received' && (await db.query(`select count(*)::int c from public.access_requests where email='spam0@example.com'`)).rows[0].c === 1,
  'recently rejected email cannot immediately re-request (silent)')
r = await asBoss(`select public.admin_approve_request($1)`, [spamReq])
ok(!r.error, 'admin can reconsider and approve a rejected request')

// Unknown signed-in user
const stranger = await signUp('stranger@example.com')
r = await user(stranger)(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'none', "unknown user is 'none'")

r = await asBoss(`select public.admin_get_stats() s`)
console.log('  final stats', JSON.stringify(r.rows?.[0]?.s))

// Search-path hardening: every SECURITY DEFINER function pins search_path
const lax = (await db.query(`
  select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).rows
ok(lax.length === 0, 'all SECURITY DEFINER functions pin search_path', JSON.stringify(lax))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
