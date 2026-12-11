// Integration test for the Supabase migration, run on PGlite (Postgres 17).
// Usage: npm run test:db   (no Docker or Supabase account needed)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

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
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null,
    created_at timestamptz not null default now(), not_after timestamptz);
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
// Idempotency: re-run every migration, in order.
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(join(dir, f), 'utf8'))
console.log('re-applied all migrations (idempotent)\n')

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
// Each test user gets a real auth.sessions row, like a Supabase sign-in.
const sessions = new Map()
async function sessionFor(u) {
  if (!sessions.has(u.id)) {
    const s = await db.query('insert into auth.sessions (user_id) values ($1) returning id', [u.id])
    sessions.set(u.id, s.rows[0].id)
  }
  return sessions.get(u.id)
}
const user = (u) => async (sql, p) =>
  as('authenticated', { sub: u.id, email: u.email, role: 'authenticated', session_id: await sessionFor(u) }, sql, p)
const service = (sql, p) => as('service_role', { role: 'service_role' }, sql, p)
const hash = (s) => createHash('sha256').update(s).digest('hex')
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

// ---------- owner-issued login codes ----------
console.log('\nLogin codes (owner-controlled OTP)')
const backdate = (email, secs) =>
  db.query(`update public.login_codes set created_at = created_at - make_interval(secs => $2) where email = $1`, [email, secs])

for (const [who, fn] of [['anon', anon], ['member', asAda]]) {
  r = await fn(`select public.login_code_issue('x@y.co', '${hash('a')}')`)
  ok(r.error && /permission denied/.test(errMsg(r)), `${who} cannot issue codes`, errMsg(r))
  r = await fn(`select public.login_code_verify('x@y.co', '${hash('a')}')`)
  ok(r.error && /permission denied/.test(errMsg(r)), `${who} cannot verify codes directly`, errMsg(r))
  r = await fn(`select * from public.login_codes`)
  ok(r.error && /permission denied/.test(errMsg(r)), `${who} cannot read login_codes`, errMsg(r))
}

const ipA = hash('ip-a')
r = await service(`select public.login_code_issue($1, $2, $3) j`, ['  New@Visitor.com ', hash('new:111111'), ipA])
let j = r.rows?.[0]?.j
ok(j?.result === 'ok' && j.status === 'unknown' && j.id, 'service role issues a code for an unknown visitor', errMsg(r) || JSON.stringify(j))
const stored1 = (await db.query(`select * from public.login_codes where email = 'new@visitor.com'`)).rows
ok(stored1.length === 1 && stored1[0].code_hash === hash('new:111111'), 'stored as hash under normalized email')
const ttl = (new Date(stored1[0].expires_at) - new Date(stored1[0].created_at)) / 1000
ok(Math.abs(ttl - 600) < 2, 'code expires after 10 minutes', String(ttl))

r = await service(`select public.login_code_issue($1, $2, $3) j`, ['new@visitor.com', hash('new:222222'), ipA])
ok(r.rows?.[0]?.j.result === 'too_soon' && r.rows[0].j.retry_after > 0, 'second code within 60s -> too_soon')

r = await service(`select public.login_code_issue($1, $2) j`, ['ada@example.com', hash('ada:1')])
ok(r.rows?.[0]?.j.status === 'approved' && r.rows[0].j.full_name === 'Ada Lovelace', 'owner email context: status + name')
r = await service(`select public.login_code_issue($1, $2) j`, ['boss@example.com', hash('boss:1')])
ok(r.rows?.[0]?.j.status === 'admin', 'owner email context: admin')

// wrong code x4 -> invalid, 5th -> locked
let results = []
for (let i = 0; i < 5; i++) {
  r = await service(`select public.login_code_verify($1, $2, $3) v`, ['new@visitor.com', hash('new:999999'), hash('ip-b')])
  results.push(r.rows?.[0]?.v)
}
ok(results.join(',') === 'invalid,invalid,invalid,invalid,locked', 'wrong codes: 4x invalid then locked', results.join(','))
r = await service(`select public.login_code_verify($1, $2) v`, ['new@visitor.com', hash('new:111111')])
ok(r.rows?.[0]?.v === 'locked', 'even the correct code fails once locked', r.rows?.[0]?.v)

// new code after the cooldown; correct code works exactly once
await backdate('new@visitor.com', 61)
r = await service(`select public.login_code_issue($1, $2, $3) j`, ['new@visitor.com', hash('new:333333'), ipA])
ok(r.rows?.[0]?.j.result === 'ok', 'new code allowed after 60s')
r = await service(`select public.login_code_verify($1, $2) v`, ['NEW@visitor.com', hash('new:333333')])
ok(r.rows?.[0]?.v === 'ok', 'correct code -> ok (email case-insensitive)')
r = await service(`select public.login_code_verify($1, $2) v`, ['new@visitor.com', hash('new:333333')])
ok(r.rows?.[0]?.v === 'invalid', 'code is single-use', r.rows?.[0]?.v)
ok((await db.query(`select status from public.approved_emails where email = 'new@visitor.com'`)).rows[0]?.status === 'active',
  'verified visitor is auto-approved')

// a newer code supersedes the older one
await backdate('new@visitor.com', 61)
await service(`select public.login_code_issue($1, $2) j`, ['new@visitor.com', hash('new:444444')])
await backdate('new@visitor.com', 61)
await service(`select public.login_code_issue($1, $2) j`, ['new@visitor.com', hash('new:555555')])
r = await service(`select public.login_code_verify($1, $2) v`, ['new@visitor.com', hash('new:444444')])
ok(r.rows?.[0]?.v === 'invalid', 'older code stops working when a new one is issued', r.rows?.[0]?.v)

// expiry
await backdate('new@visitor.com', 61)
await service(`select public.login_code_issue($1, $2) j`, ['new@visitor.com', hash('new:666666')])
await db.query(`update public.login_codes set expires_at = now() - interval '1 second' where code_hash = $1`, [hash('new:666666')])
r = await service(`select public.login_code_verify($1, $2) v`, ['new@visitor.com', hash('new:666666')])
ok(r.rows?.[0]?.v === 'expired', 'expired code -> expired', r.rows?.[0]?.v)

// revoked members are not re-approved by a code
await asBoss(`select public.admin_revoke_access('guest@example.com')`)
await service(`select public.login_code_issue($1, $2) j`, ['guest@example.com', hash('guest:1')])
r = await service(`select public.login_code_verify($1, $2) v`, ['guest@example.com', hash('guest:1')])
ok(r.rows?.[0]?.v === 'ok' && (await db.query(`select status from public.approved_emails where email='guest@example.com'`)).rows[0].status === 'revoked',
  'revoked member: code accepted but access stays revoked')

// pending request is closed as approved
await anon(`select public.submit_access_request($1,$2,$3)`, ['Pat Pending', 'pat@example.com', REASON], { 'cf-connecting-ip': '5.5.5.5' })
await service(`select public.login_code_issue($1, $2) j`, ['pat@example.com', hash('pat:1')])
await service(`select public.login_code_verify($1, $2) v`, ['pat@example.com', hash('pat:1')])
ok((await db.query(`select status from public.access_requests where email='pat@example.com'`)).rows[0].status === 'approved',
  'pending request is marked approved after verification')

// auto-approve can be switched off
await service(`select public.login_code_issue($1, $2) j`, ['manual@example.com', hash('m:1')])
await service(`select public.login_code_verify($1, $2, null, 5, false) v`, ['manual@example.com', hash('m:1')])
ok((await db.query(`select count(*)::int c from public.approved_emails where email='manual@example.com'`)).rows[0].c === 0,
  'with auto-approve off, verification does not grant access')

// rate limits
let ipLimited = null
for (let i = 0; i < 11; i++) {
  r = await service(`select public.login_code_issue($1, $2, $3) j`, [`ip${i}@example.com`, hash('ip:' + i), hash('ip-flood')])
  if (r.rows?.[0]?.j.result !== 'ok') { ipLimited = { i, res: r.rows?.[0]?.j.result }; break }
}
ok(ipLimited?.i === 10 && ipLimited.res === 'rate_limited', '11th code from one IP within an hour is refused', JSON.stringify(ipLimited))
let failLimited = null
for (let i = 0; i < 21; i++) {
  r = await service(`select public.login_code_verify($1, $2, $3) v`, [`guess${i}@example.com`, hash('x'), hash('ip-guesser')])
  if (r.rows?.[0]?.v === 'rate_limited') { failLimited = i; break }
}
ok(failLimited === 20, 'verification blocked after 20 failures per IP in 15 minutes', String(failLimited))
await db.query(`delete from public.login_codes`)
let globalLimited = null
for (let i = 0; i < 51; i++) {
  r = await service(`select public.login_code_issue($1, $2) j`, [`g${i}@example.com`, hash('g:' + i)])
  if (r.rows?.[0]?.j.result !== 'ok') { globalLimited = i; break }
}
ok(globalLimited === 50, 'global limit: 50 codes per hour', String(globalLimited))

// ---------- server-side session validity ----------
console.log('\nSessions')
r = await asAda(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'approved', 'live session: approved')
const adaSession = sessions.get(ada.id)
await db.query(`update auth.sessions set created_at = now() - interval '8 days' where id = $1`, [adaSession])
r = await asAda(`select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'expired', "session older than 7 days -> 'expired'", r.rows?.[0]?.s)
r = await asAda(`select count(*)::int c from public.private_content`)
ok(r.rows?.[0].c === 0, 'expired session cannot read content')
await db.query(`update auth.sessions set created_at = now() where id = $1`, [adaSession])
r = await asAda(`select count(*)::int c from public.private_content`)
ok(r.rows?.[0].c === 3, 'fresh session reads content again')
await db.query(`delete from auth.sessions where id = $1`, [adaSession]) // = sign-out / session revoked
r = await asAda(`select count(*)::int c from public.private_content`)
ok(r.rows?.[0].c === 0, 'signed-out session (still-valid JWT) cannot read content')
r = await as('authenticated', { sub: boss.id, email: boss.email, role: 'authenticated' }, `select public.admin_get_stats()`)
ok(errMsg(r) === 'not_authorized', 'admin JWT without a session cannot use admin functions', errMsg(r))
const adaLive = (await db.query('insert into auth.sessions (user_id) values ($1) returning id', [ada.id])).rows[0].id
r = await as('authenticated', { sub: boss.id, email: boss.email, role: 'authenticated', session_id: adaLive },
  `select public.get_my_access_status() s`)
ok(r.rows?.[0].s === 'expired', "another user's session id is not accepted", r.rows?.[0]?.s)

// Search-path hardening: every SECURITY DEFINER function pins search_path
const lax = (await db.query(`
  select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).rows
ok(lax.length === 0, 'all SECURITY DEFINER functions pin search_path', JSON.stringify(lax))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
