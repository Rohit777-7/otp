// Runs the real Edge Function code (supabase/functions/*/index.ts) under Node,
// with the real SQL migrations on an embedded Postgres (PGlite). Supabase's
// REST/Auth APIs and Resend are replaced by an in-process fetch mock that
// executes RPCs against PGlite as the service_role.
// Usage: npm run test:functions
import { PGlite } from '@electric-sql/pglite'
import { createHmac } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { register } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

register('./npm-specifier-loader.mjs', import.meta.url)

const ROOT = process.cwd()
const SUPABASE_URL = 'https://mock.supabase.co'
const SECRET = 'test-secret-'.padEnd(48, 'x')
const OWNER = 'owner@example.com'
const ORIGIN = 'https://otp-rohit.vercel.app'

// ---------------- database ----------------
const db = new PGlite()
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null,
    created_at timestamptz not null default now(), not_after timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant execute on function auth.jwt(), auth.uid() to anon, authenticated;
`)
const migDir = join(ROOT, 'supabase', 'migrations')
for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(join(migDir, f), 'utf8'))

// ---------------- environment + Deno shim ----------------
const env = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-key',
  RESEND_API_KEY: 're_test',
  OWNER_EMAIL: OWNER,
  OTP_HASH_SECRET: SECRET,
  ALLOWED_ORIGINS: `${ORIGIN}, http://localhost:5173`,
}
globalThis.Deno = { env: { get: (k) => env[k] }, serve: () => {} }

// ---------------- fetch mock ----------------
const sent = []        // emails "sent" via Resend
let resendFails = false
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url)
  const method = (init.method || input.method || 'GET').toUpperCase()
  const bodyText = init.body ?? (typeof input === 'object' && input.body ? await input.text() : null)
  const body = bodyText ? JSON.parse(bodyText) : null
  const reply = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

  if (url.origin === 'https://api.resend.com') {
    if (resendFails) return reply(403, { message: 'testing failure' })
    sent.push({ ...body, auth: (init.headers?.Authorization ?? init.headers?.authorization) })
    return reply(200, { id: 'email_' + sent.length })
  }
  if (url.origin !== SUPABASE_URL) return realFetch(input, init)

  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = url.pathname.split('/').pop()
    const keys = Object.keys(body || {})
    const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`
    await db.exec('set role service_role')
    try {
      const r = await db.query(sql, keys.map((k) => body[k]))
      return reply(200, r.rows[0].r)
    } catch (e) {
      return reply(400, { message: e.message, code: e.code })
    } finally {
      await db.exec('reset role')
    }
  }
  if (url.pathname === '/auth/v1/admin/users' && method === 'POST') {
    const exists = (await db.query('select id from auth.users where email = $1', [body.email])).rows[0]
    if (exists) return reply(422, { code: 'email_exists', msg: 'A user with this email address has already been registered' })
    const u = (await db.query('insert into auth.users (email) values ($1) returning id, email', [body.email])).rows[0]
    return reply(200, { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated' })
  }
  if (url.pathname === '/auth/v1/admin/generate_link') {
    const u = (await db.query('select id, email from auth.users where email = $1', [body.email])).rows[0]
    return reply(200, { id: u.id, email: u.email, action_link: 'x', email_otp: '000000', hashed_token: 'hash-' + u.id, redirect_to: '', verification_type: body.type })
  }
  if (url.pathname === '/auth/v1/verify') {
    const id = String(body.token_hash).replace('hash-', '')
    const s = (await db.query('insert into auth.sessions (user_id) values ($1) returning id', [id])).rows[0]
    const now = Math.floor(Date.now() / 1000)
    return reply(200, {
      access_token: `header.${Buffer.from(JSON.stringify({ sub: id, session_id: s.id, exp: now + 3600 })).toString('base64url')}.sig`,
      refresh_token: 'refresh-' + s.id, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
      user: { id, aud: 'authenticated', role: 'authenticated' },
    })
  }
  return reply(404, { message: 'unmocked ' + url.pathname })
}

// ---------------- load the real functions ----------------
const load = async (name) => (await import(pathToFileURL(join(ROOT, 'supabase', 'functions', name, 'index.ts')).href)).handler
const requestCode = await load('request-code')
const verifyCode = await load('verify-code')

const post = (handler, body, { origin = ORIGIN, ip = '203.0.113.7' } = {}) =>
  handler(new Request('https://mock.supabase.co/functions/v1/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}), ...(ip ? { 'cf-connecting-ip': ip } : {}) },
    body: JSON.stringify(body),
  }))
const parse = async (res) => ({ status: res.status, body: await res.json().catch(() => null), headers: res.headers })
const lastCode = () => /Code: (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1]
const backdate = (email) => db.query(`update public.login_codes set created_at = created_at - interval '61 seconds' where email = $1`, [email])

let pass = 0, fail = 0
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, extra) } }

// ---------------- request-code ----------------
console.log('request-code')
let r = await requestCode(new Request('https://x/', { method: 'OPTIONS', headers: { origin: ORIGIN } }))
ok(r.status === 204 && r.headers.get('access-control-allow-origin') === ORIGIN, 'CORS preflight allowed for site origin')
r = await parse(await post(requestCode, { email: 'a@b.co' }, { origin: 'https://evil.example' }))
ok(r.status === 403 && !r.headers.get('access-control-allow-origin'), 'other origins are refused')
r = await parse(await requestCode(new Request('https://x/', { method: 'GET', headers: { origin: ORIGIN } })))
ok(r.status === 405, 'GET not allowed')
r = await parse(await post(requestCode, { email: 'not-an-email' }))
ok(r.status === 400 && r.body.error === 'invalid_email', 'invalid email -> 400')

r = await parse(await post(requestCode, { email: '  Visitor@Example.com ' }))
ok(r.status === 200 && r.body.ok === true, 'valid request -> 200', JSON.stringify(r.body))
ok(sent.length === 1 && sent[0].to.length === 1 && sent[0].to[0] === OWNER, 'email sent ONLY to the owner', JSON.stringify(sent[0]?.to))
ok(/onboarding@resend\.dev/.test(sent[0].from) && sent[0].auth === 'Bearer re_test', 'uses Resend sender + API key')
const code1 = lastCode()
ok(/^\d{6}$/.test(code1) && sent[0].html.includes(code1), 'owner email contains a 6-digit code')
ok(!JSON.stringify(r.body).includes(code1), 'code is NOT returned to the visitor')
ok(sent[0].subject.includes('visitor@example.com') && /Unknown/.test(sent[0].text), 'owner email names the visitor and their status')
const row = (await db.query(`select * from public.login_codes where email = 'visitor@example.com'`)).rows[0]
ok(row.code_hash === createHmac('sha256', SECRET).update(`visitor@example.com:${code1}`).digest('hex'), 'database stores HMAC(secret, email:code), not the code')
ok(row.ip_hash && row.ip_hash !== '203.0.113.7' && row.ip_hash.length === 64, 'IP stored only as a keyed hash')

r = await parse(await post(requestCode, { email: 'visitor@example.com' }))
ok(r.status === 429 && r.body.error === 'too_soon' && r.body.retry_after > 0 && sent.length === 1, 'second request within 60s -> 429 too_soon, no email')

const codes = new Set()
for (let i = 0; i < 8; i++) {
  await post(requestCode, { email: `rand${i}@example.com` }, { ip: `198.51.100.${i}` })
  codes.add(lastCode())
}
ok(codes.size === 8, 'codes are random (8 distinct)')

r = await parse(await post(requestCode, { email: '<script>alert(1)</script>@evil.co' }, { ip: '198.51.100.50' }))
ok(r.status === 200 && !sent.at(-1).html.includes('<script>') && sent.at(-1).html.includes('&lt;script&gt;'), 'visitor input is HTML-escaped in the owner email')

resendFails = true
r = await parse(await post(requestCode, { email: 'unlucky@example.com' }, { ip: '198.51.100.60' }))
resendFails = false
ok(r.status === 502 && r.body.error === 'email_failed', 'Resend failure -> 502')
const cancelled = (await db.query(`select expires_at <= now() as dead from public.login_codes where email = 'unlucky@example.com'`)).rows[0]
ok(cancelled?.dead === true, 'code is cancelled when the email could not be sent')

env.OTP_HASH_SECRET = 'short'
r = await parse(await post(requestCode, { email: 'x@example.com' }))
ok(r.status === 500 && r.body.error === 'server_misconfigured', 'weak/missing secret -> 500 server_misconfigured')
env.OTP_HASH_SECRET = SECRET

// ---------------- verify-code ----------------
console.log('\nverify-code')
r = await parse(await post(verifyCode, { email: 'visitor@example.com', code: '12ab56' }))
ok(r.status === 400 && r.body.error === 'invalid_code', 'malformed code rejected before the database')
const wrong = code1 === '000000' ? '111111' : '000000'
r = await parse(await post(verifyCode, { email: 'visitor@example.com', code: wrong }))
ok(r.status === 400 && r.body.error === 'invalid_code', 'wrong code -> invalid_code')
r = await parse(await post(verifyCode, { email: 'visitor@example.com', code: code1 }, { origin: 'https://evil.example' }))
ok(r.status === 403, 'verify from another origin refused')
r = await parse(await post(verifyCode, { email: 'VISITOR@example.com', code: code1 }))
ok(r.status === 200 && r.body.session?.access_token && r.body.session?.refresh_token, 'correct code -> session tokens', JSON.stringify(r.body))
ok((await db.query(`select count(*)::int c from auth.users where email = 'visitor@example.com'`)).rows[0].c === 1, 'auth user created for the visitor')
ok((await db.query(`select count(*)::int c from auth.sessions`)).rows[0].c === 1, 'a real auth session was created')
ok((await db.query(`select status from public.approved_emails where email = 'visitor@example.com'`)).rows[0]?.status === 'active', 'visitor approved (auto-approve on)')
r = await parse(await post(verifyCode, { email: 'visitor@example.com', code: code1 }))
ok(r.status === 400 && r.body.error === 'invalid_code', 'same code cannot be used twice')

// existing user: no duplicate account
await backdate('visitor@example.com')
await post(requestCode, { email: 'visitor@example.com' })
r = await parse(await post(verifyCode, { email: 'visitor@example.com', code: lastCode() }))
ok(r.status === 200 && (await db.query(`select count(*)::int c from auth.users where email = 'visitor@example.com'`)).rows[0].c === 1,
  'returning user signs in again without a duplicate account')

// lockout
await post(requestCode, { email: 'locky@example.com' }, { ip: '198.51.100.70' })
const lockCode = lastCode()
const bad = lockCode === '999999' ? '888888' : '999999'
const errs = []
for (let i = 0; i < 5; i++) errs.push((await parse(await post(verifyCode, { email: 'locky@example.com', code: bad }, { ip: '198.51.100.71' }))).body.error)
ok(errs.join(',') === 'invalid_code,invalid_code,invalid_code,invalid_code,code_locked', '5 wrong attempts lock the code', errs.join(','))
r = await parse(await post(verifyCode, { email: 'locky@example.com', code: lockCode }))
ok(r.status === 400 && r.body.error === 'code_locked', 'correct code rejected after lockout')

// expiry
await post(requestCode, { email: 'late@example.com' }, { ip: '198.51.100.80' })
const lateCode = lastCode()
await db.query(`update public.login_codes set expires_at = now() - interval '1 second' where email = 'late@example.com'`)
r = await parse(await post(verifyCode, { email: 'late@example.com', code: lateCode }))
ok(r.status === 400 && r.body.error === 'code_expired', 'expired code -> code_expired')

// auto-approve off
env.AUTO_APPROVE_ON_VERIFY = 'false'
await post(requestCode, { email: 'manual@example.com' }, { ip: '198.51.100.90' })
r = await parse(await post(verifyCode, { email: 'manual@example.com', code: lastCode() }))
ok(r.status === 200 && (await db.query(`select count(*)::int c from public.approved_emails where email = 'manual@example.com'`)).rows[0].c === 0,
  'AUTO_APPROVE_ON_VERIFY=false: signed in but not approved')
delete env.AUTO_APPROVE_ON_VERIFY

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
