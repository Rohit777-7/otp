// End-to-end UI + flow tests against a mocked Supabase API, in real Chrome.
// Serves the production build with the exact headers from vercel.json (CSP etc.).
import { chromium } from 'playwright-core'
import http from 'node:http'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { build } from 'vite'

// Usage: npm run test:e2e  (uses your installed Chrome; set E2E_BROWSER_CHANNEL=msedge for Edge)
const ROOT = process.cwd()
const DIST = join(ROOT, 'dist-e2e')
const SHOTS = join(import.meta.dirname, 'screenshots')

// Build the app pointed at a fake Supabase project that this script mocks.
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_e2e_mock'
await build({ root: ROOT, logLevel: 'warn', build: { outDir: DIST, emptyOutDir: true } })
mkdirSync(SHOTS, { recursive: true })
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'))
const globalHeaders = vercel.headers.find((h) => h.source === '/(.*)').headers

// ---------------- static server w/ SPA fallback + vercel headers -------------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  let file = join(DIST, decodeURIComponent(url.pathname))
  if (!existsSync(file) || url.pathname === '/' || !extname(file)) file = join(DIST, 'index.html')
  for (const h of globalHeaders) {
    if (h.key === 'Strict-Transport-Security') continue
    // upgrade-insecure-requests would break plain-http localhost testing
    res.setHeader(h.key, h.key === 'Content-Security-Policy' ? h.value.replace('; upgrade-insecure-requests', '') : h.value)
  }
  res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream')
  res.end(readFileSync(file))
})
await new Promise((r) => server.listen(4173, r))
const BASE = 'http://localhost:4173'

// ---------------- mock Supabase ----------------------------------------------
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const users = {
  'member@example.com': { id: '11111111-1111-4111-8111-111111111111', status: 'approved', name: 'Margaux Member' },
  'pending@example.com': { id: '22222222-2222-4222-8222-222222222222', status: 'pending', name: 'Pat Pending' },
  'boss@example.com': { id: '33333333-3333-4333-8333-333333333333', status: 'admin', name: 'Bea Boss' },
}
const calls = []
function userFromAuth(req) {
  const tok = (req.headers().authorization || '').replace('Bearer ', '')
  const parts = tok.split('.')
  if (parts.length !== 3) return null
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString()) } catch { return null }
}
function session(email) {
  const u = users[email]
  const now = Math.floor(Date.now() / 1000)
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() }
  const access_token = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: u.id, email, role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now })}.sig`
  return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'refresh-' + u.id, user }
}
const requests = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', full_name: 'Ada Lovelace', email: 'ada@example.com', reason: 'I collect early analytical engines and would love a preview.', status: 'pending', admin_note: null, reviewed_at: null, created_at: '2026-12-01T10:00:00Z' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', full_name: 'Grace Hopper', email: 'grace@example.com', reason: 'Referred by a current member; long-time admirer of the house.', status: 'pending', admin_note: null, reviewed_at: null, created_at: '2026-12-03T10:00:00Z' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000003', full_name: 'Spam Bot', email: 'spam@example.com', reason: 'Buy cheap watches at this totally legit website now.', status: 'rejected', admin_note: 'spam', reviewed_at: '2026-12-04T10:00:00Z', created_at: '2026-12-02T10:00:00Z' },
]
const approved = [
  { email: 'member@example.com', full_name: 'Margaux Member', status: 'active', approved_at: '2026-11-20T10:00:00Z', revoked_at: null, note: null, request_id: null },
  { email: 'boss@example.com', full_name: 'Bea Boss', status: 'active', approved_at: '2026-11-01T10:00:00Z', revoked_at: null, note: null, request_id: null },
]
const content = [
  { id: 'c1', slug: 'welcome', title: 'Welcome to the House', category: 'Letter', summary: 'A short note for new members on what to expect.', body: 'Thank you for joining us.\n\nThis space is shared with a small number of invited members.', published: true, sort_order: 10, created_at: '2026-12-01T00:00:00Z' },
  { id: 'c2', slug: 'the-collection', title: 'The Collection', category: 'Preview', summary: 'An early look at the pieces currently in preparation.', body: 'The first collection is being finalized.', published: true, sort_order: 20, created_at: '2026-12-01T00:00:00Z' },
  { id: 'c3', slug: 'house-calendar', title: 'House Calendar', category: 'Schedule', summary: 'Private viewings and member evenings for the coming season.', body: 'Dates will be posted here first.', published: true, sort_order: 30, created_at: '2026-12-01T00:00:00Z' },
]

async function handleSupabase(route) {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const method = req.method()
  const body = req.postData() ? JSON.parse(req.postData()) : null
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const json = (status, data) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: data === undefined ? '' : JSON.stringify(data) })
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
  calls.push({ method, path, body, search: url.search })
  const claims = userFromAuth(req)
  const me = claims && users[claims.email]

  // Edge Functions (owner-controlled codes)
  if (path === '/functions/v1/request-code') {
    if (body.email === 'ratelimited@example.com') return json(429, { error: 'rate_limited' })
    return json(200, { ok: true, expires_in: 600 })
  }
  if (path === '/functions/v1/verify-code') {
    if (body.code === '123456' && users[body.email]) {
      const s = session(body.email)
      return json(200, { ok: true, session: { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at } })
    }
    return json(400, { error: 'invalid_code' })
  }
  if (path === '/auth/v1/user') return me ? json(200, session(claims.email).user) : json(401, { msg: 'invalid' })
  if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors })

  if (path === '/rest/v1/rpc/get_my_access_status') return me ? json(200, me.status) : json(401, { code: 'PGRST301', message: 'JWT expired' })
  if (path === '/rest/v1/rpc/touch_my_profile') return route.fulfill({ status: 204, headers: cors })
  if (path === '/rest/v1/rpc/submit_access_request') return json(200, 'received')
  if (path === '/rest/v1/private_content') return json(200, me && (me.status === 'approved' || me.status === 'admin') ? content : [])
  if (path === '/rest/v1/user_profiles') {
    const row = me ? { id: me.id, email: claims.email, full_name: me.name, created_at: '2026-11-01T00:00:00Z' } : null
    const wantsObject = (req.headers().accept || '').includes('vnd.pgrst.object')
    return json(200, wantsObject ? row : row ? [row] : [])
  }
  // ---- admin
  const isAdmin = me?.status === 'admin'
  const deny = () => json(400, { code: '42501', message: 'not_authorized' })
  if (path === '/rest/v1/rpc/admin_get_stats') {
    if (!isAdmin) return deny()
    return json(200, {
      total: requests.length,
      pending: requests.filter((r) => r.status === 'pending').length,
      rejected: requests.filter((r) => r.status === 'rejected').length,
      approved: approved.filter((a) => a.status === 'active').length,
      revoked: approved.filter((a) => a.status === 'revoked').length,
    })
  }
  if (path === '/rest/v1/access_requests') {
    if (!isAdmin) return json(200, [])
    const st = url.searchParams.get('status')?.replace('eq.', '')
    const or = url.searchParams.get('or')
    let rows = requests.filter((r) => !st || r.status === st)
    if (or) {
      const term = /ilike\.\*(.*?)\*/.exec(or)?.[1]?.toLowerCase() ?? ''
      rows = rows.filter((r) => r.full_name.toLowerCase().includes(term) || r.email.includes(term))
    }
    return json(200, rows)
  }
  if (path === '/rest/v1/approved_emails') {
    if (!isAdmin) return json(200, [])
    const st = url.searchParams.get('status')?.replace('eq.', '')
    return json(200, approved.filter((a) => !st || a.status === st))
  }
  if (path === '/rest/v1/admin_users') return json(200, isAdmin ? [{ email: 'boss@example.com' }] : [])
  if (path === '/rest/v1/rpc/admin_approve_request') {
    if (!isAdmin) return deny()
    const r = requests.find((x) => x.id === body.p_request_id)
    r.status = 'approved'; r.reviewed_at = new Date().toISOString()
    approved.unshift({ email: r.email, full_name: r.full_name, status: 'active', approved_at: r.reviewed_at, revoked_at: null })
    return route.fulfill({ status: 204, headers: cors })
  }
  if (path === '/rest/v1/rpc/admin_revoke_access') {
    if (!isAdmin) return deny()
    const a = approved.find((x) => x.email === body.p_email)
    a.status = 'revoked'; a.revoked_at = new Date().toISOString()
    if (users[a.email]) users[a.email].status = 'revoked'
    return route.fulfill({ status: 204, headers: cors })
  }
  return json(404, { message: 'unmocked ' + path })
}

// ---------------- test runner ----------------
let pass = 0, fail = 0
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, extra) } }
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || 'chrome', headless: true })
const problems = []

async function newPage(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' })
  await ctx.route('https://mock.supabase.co/**', handleSupabase)
  const page = await ctx.newPage()
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${m.text()}`) })
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`))
  })
  return { ctx, page }
}
const shot = (page, name, full = true) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full })
const settle = (page) => page.waitForTimeout(350)

async function signIn(page, email) {
  await page.goto(BASE + '/login')
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: /request a code/i }).click()
  await page.waitForURL('**/verify')
  await page.getByLabel('Verification code').fill('123456')
}

// 1. Landing page visuals
console.log('Landing')
{
  const { ctx, page } = await newPage()
  await page.goto(BASE)
  await page.waitForLoadState('networkidle')
  ok(await page.getByRole('heading', { level: 1, name: 'Rational House' }).isVisible(), 'brand title visible')
  ok(await page.getByText('Private Preview', { exact: true }).isVisible(), 'PRIVATE PREVIEW label')
  ok(await page.getByRole('button', { name: /i have access/i }).isVisible(), '"I have access" present')
  ok(await page.getByRole('link', { name: /request access/i }).isVisible(), '"Request access" present')
  ok(await page.getByRole('button', { name: /request a code/i }).isVisible(), '"Request a code" present')
  ok((await page.title()) === 'Rational House · Private Preview', 'document title')
  const fontOk = await page.evaluate(() => document.fonts.check('300 48px "Cormorant Garamond Variable"'))
  ok(fontOk, 'self-hosted display font loaded')
  await settle(page); await shot(page, '01-landing-desktop', false)
  await page.getByRole('button', { name: /i have access/i }).click()
  ok(await page.evaluate(() => document.activeElement?.type === 'email'), '"I have access" focuses the email field')
  await page.getByRole('button', { name: /request a code/i }).click()
  ok(await page.getByText('Please enter your email address.').isVisible(), 'empty email -> inline error')
  await page.getByLabel('Email address').fill('not-an-email')
  await page.getByRole('button', { name: /request a code/i }).click()
  ok(await page.getByText('Please enter a valid email address.').isVisible(), 'invalid email -> inline error')
  ok(!calls.some((c) => c.path === '/functions/v1/request-code'), 'no code request sent for invalid input')
  await page.getByLabel('Email address').fill('ratelimited@example.com')
  await page.getByRole('button', { name: /request a code/i }).click()
  ok(await page.getByText(/too many attempts/i).isVisible(), 'server rate limit -> friendly message')
  await shot(page, '02-landing-errors', false)
  await ctx.close()

  const m = await newPage({ width: 390, height: 844 })
  await m.page.goto(BASE); await m.page.waitForLoadState('networkidle'); await settle(m.page)
  await shot(m.page, '03-landing-mobile')
  const overflow = await m.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  ok(!overflow, 'no horizontal overflow on mobile')
  await m.ctx.close()
}

// 2. Request access
console.log('\nRequest access')
{
  const { ctx, page } = await newPage()
  await page.goto(BASE)
  await page.getByRole('link', { name: /request access/i }).click()
  await page.waitForURL('**/request-access')
  await page.getByRole('button', { name: /submit request/i }).click()
  ok(await page.getByText('Please enter your full name.').isVisible(), 'name required')
  ok(await page.getByText('Please enter your email address.').isVisible(), 'email required')
  ok(await page.getByText(/why you would like access/i).isVisible(), 'reason required')
  await settle(page); await shot(page, '04-request-errors')
  await page.getByLabel('Full name').fill('  Ada   Lovelace ')
  await page.getByLabel('Email address').fill(' ADA@Example.com ')
  await page.getByLabel(/why would you like access/i).fill('I collect early analytical engines and would love a preview.')
  await page.getByRole('button', { name: /submit request/i }).click()
  await page.getByText('Thank you').waitFor()
  const sub = calls.filter((c) => c.path === '/rest/v1/rpc/submit_access_request')
  ok(sub.length === 1, 'exactly one submission')
  ok(sub[0]?.body.p_email === 'ada@example.com' && sub[0]?.body.p_full_name === 'Ada Lovelace', 'email normalized + name cleaned before sending', JSON.stringify(sub[0]?.body))
  ok(await page.getByText('ada@example.com').isVisible(), 'success state shows email')
  await settle(page); await shot(page, '05-request-success')
  // honeypot: bots filling the hidden field get a fake success, no write
  await page.goto(BASE + '/request-access')
  await page.getByLabel('Full name').fill('Bot Bot')
  await page.getByLabel('Email address').fill('bot@example.com')
  await page.getByLabel(/why would you like access/i).fill('I am a bot and I fill every single field.')
  await page.locator('input[name="website"]').fill('http://spam', { force: true })
  await page.getByRole('button', { name: /submit request/i }).click()
  await page.getByText('Thank you').waitFor()
  ok(calls.filter((c) => c.path === '/rest/v1/rpc/submit_access_request').length === 1, 'honeypot submission is not sent to the server')
  await ctx.close()
}

// 3. Approved member: OTP login -> dashboard -> content -> revoke -> sign out
console.log('\nMember login')
{
  const { ctx, page } = await newPage()
  await page.goto(BASE + '/dashboard')
  await page.waitForURL('**/login')
  ok(true, 'logged-out /dashboard redirects to /login')
  await page.getByLabel('Email address').fill('  Member@Example.com ')
  await page.getByRole('button', { name: /request a code/i }).click()
  await page.waitForURL('**/verify')
  const otp = calls.filter((c) => c.path === '/functions/v1/request-code')
  ok(otp.at(-1)?.body.email === 'member@example.com', 'code requested (Edge Function) for normalized email')
  ok(!calls.some((c) => c.path === '/auth/v1/otp'), "Supabase's own email OTP is not used")
  ok(await page.getByText(/codes are not emailed to visitors/i).isVisible(), 'verify page says to get the code from the owner')
  ok(await page.getByText('member@example.com').isVisible(), 'verify page shows email')
  await settle(page); await shot(page, '06-verify')
  await page.getByLabel('Verification code').fill('000000')
  await page.getByText(/that code is not correct/i).waitFor()
  ok(true, 'wrong code -> friendly error')
  await settle(page); await shot(page, '07-verify-error', false)
  ok(await page.getByText(/request again in \d+s/).isVisible(), 'resend cooldown shown')
  await page.reload()
  ok(await page.getByText('member@example.com').isVisible() && await page.getByText(/request again in \d+s/).isVisible(), 'email + cooldown survive refresh')
  await page.getByLabel('Verification code').fill('123456')
  await page.waitForURL('**/dashboard')
  ok(true, 'correct code -> /dashboard (originally requested page)')
  await page.getByRole('heading', { name: 'Welcome, Margaux' }).waitFor()
  ok(true, 'greets member by first name from profile')
  await page.getByText('The Collection').waitFor()
  ok((await page.getByRole('button', { name: /read/i }).count()) === 3, 'shows 3 content items')
  await settle(page); await shot(page, '08-dashboard')
  ok(!(await page.getByRole('link', { name: 'Admin' }).isVisible()), 'no Admin link for members')
  await page.getByRole('button', { name: /welcome to the house/i }).click()
  await page.getByRole('dialog').waitFor()
  await settle(page); await shot(page, '09-content-dialog', false)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  ok(!(await page.getByRole('dialog').isVisible()), 'Escape closes dialog')
  await page.goto(BASE + '/admin')
  await page.waitForURL('**/dashboard')
  ok(true, 'member visiting /admin is sent to /dashboard')
  await page.goto(BASE + '/')
  await page.waitForURL('**/dashboard')
  ok(true, 'signed-in member visiting / goes to /dashboard')
  // session persists across a new tab in the same browser profile
  const p2 = await ctx.newPage(); await p2.goto(BASE + '/dashboard'); await p2.getByText('The Collection').waitFor()
  ok(true, 'session persists in a new tab'); await p2.close()

  ok(calls.some((c) => c.path === '/functions/v1/verify-code' && c.body.code === '123456'), 'code verified by the verify-code Edge Function')

  // Revocation while signed in: next focus re-check kicks the user out
  users['member@example.com'].status = 'revoked'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForURL('**/access-denied')
  ok(await page.getByText('Your access has ended').isVisible(), 'revoked member is redirected on focus re-check')
  await settle(page); await shot(page, '10-revoked', false)
  await page.getByRole('button', { name: /sign out/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/access-denied'))
  ok(calls.some((c) => c.path === '/auth/v1/logout' && c.search.includes('scope=global')), 'sign-out revokes session globally')
  const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('auth-token')))
  ok(stored.length === 0, 'session removed from storage')
  users['member@example.com'].status = 'approved'
  await ctx.close()
}

// 3b. Server-side session expiry
console.log('\nSession expiry')
{
  const { ctx, page } = await newPage()
  await signIn(page, 'member@example.com')
  await page.waitForURL('**/dashboard')
  users['member@example.com'].status = 'expired'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForURL('**/login')
  ok(await page.getByText('Your session has ended').isVisible(), "server says 'expired' -> signed out with a notice")
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('auth-token')))
  ok(left.length === 0, 'expired session cleared from the browser')
  await settle(page); await shot(page, '10b-session-expired', false)
  users['member@example.com'].status = 'approved'
  await ctx.close()
}

// 4. Pending user
console.log('\nPending user')
{
  const { ctx, page } = await newPage()
  await signIn(page, 'pending@example.com')
  await page.waitForURL('**/pending')
  ok(await page.getByText('Your request is under review').isVisible(), 'pending page shown')
  const contentCalls = calls.filter((c) => c.path === '/rest/v1/private_content').length
  await page.goto(BASE + '/dashboard'); await page.waitForURL('**/pending')
  ok(calls.filter((c) => c.path === '/rest/v1/private_content').length === contentCalls, 'pending user is routed away before content is requested')
  await settle(page); await shot(page, '11-pending', false)
  users['pending@example.com'].status = 'approved'
  await page.getByRole('button', { name: /check again/i }).click()
  await page.waitForURL('**/dashboard')
  ok(true, '"Check again" after approval opens the dashboard')
  users['pending@example.com'].status = 'pending'
  await ctx.close()
}

// 5. Admin
console.log('\nAdmin')
{
  const { ctx, page } = await newPage()
  await signIn(page, 'boss@example.com')
  await page.waitForURL('**/admin')
  await page.getByText('Total requests').waitFor()
  await page.getByText('Ada Lovelace').waitFor()
  ok((await page.locator('ul li button').count()) === 2, 'pending filter shows 2 requests')
  await settle(page); await shot(page, '12-admin')
  await page.getByPlaceholder('Search name or email').fill('grace')
  await page.waitForTimeout(600)
  ok((await page.locator('ul li button').count()) === 1, 'search narrows to 1 result')
  ok(calls.some((c) => c.path === '/rest/v1/access_requests' && decodeURIComponent(c.search).includes('ilike.*grace*')), 'search sent to server as ilike filter')
  await page.getByPlaceholder('Search name or email').fill('')
  await page.waitForTimeout(600)
  await page.getByText('Ada Lovelace').click()
  await page.getByRole('dialog').waitFor()
  await settle(page); await shot(page, '13-admin-request-detail', false)
  await page.getByRole('button', { name: /^approve$/i }).click()
  await page.getByText('Approved ada@example.com.').waitFor()
  ok(calls.some((c) => c.path === '/rest/v1/rpc/admin_approve_request' && c.body.p_request_id === 'aaaaaaaa-0000-4000-8000-000000000001'), 'approve calls RPC with request id')
  await page.waitForTimeout(400)
  ok((await page.locator('ul li button').count()) === 1, 'approved request leaves the pending list')
  await page.getByRole('tab', { name: /members/i }).click()
  await page.getByText('ada@example.com').first().waitFor()
  await settle(page); await shot(page, '14-admin-members')
  const bossRow = page.locator('li', { hasText: 'boss@example.com' })
  ok((await bossRow.getByRole('button', { name: /revoke/i }).count()) === 0, 'no revoke button on admin rows')
  await page.locator('li', { hasText: 'member@example.com' }).getByRole('button', { name: /revoke/i }).click()
  await page.getByRole('dialog').waitFor()
  await settle(page); await shot(page, '15-admin-revoke-confirm', false)
  await page.getByRole('button', { name: /revoke access/i }).click()
  await page.getByText('Revoked access for member@example.com.').waitFor()
  ok(calls.some((c) => c.path === '/rest/v1/rpc/admin_revoke_access' && c.body.p_email === 'member@example.com'), 'revoke calls RPC')
  await ctx.close()

  const m = await newPage({ width: 390, height: 844 })
  await signIn(m.page, 'boss@example.com'); await m.page.waitForURL('**/admin'); await m.page.getByText('Grace Hopper').waitFor(); await settle(m.page)
  await shot(m.page, '16-admin-mobile')
  ok(!(await m.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'admin: no horizontal overflow on mobile')
  await m.ctx.close()
}

// 6. Misc
console.log('\nMisc')
{
  const { ctx, page } = await newPage()
  await page.goto(BASE + '/no/such/page')
  ok(await page.getByText('This door does not open').isVisible(), 'custom 404')
  await settle(page); await shot(page, '17-404', false)
  await page.goto(BASE + '/verify')
  await page.waitForURL('**/login')
  ok(true, '/verify without an email redirects to /login')
  // expired/invalid stored session: server says JWT expired -> local sign-out
  await page.evaluate(() => localStorage.setItem('sb-mock-auth-token', JSON.stringify({
    access_token: 'a.eyJzdWIiOiJ4IiwiZW1haWwiOiJnaG9zdEBleGFtcGxlLmNvbSJ9.c', refresh_token: 'r', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'x', email: 'ghost@example.com', aud: 'authenticated' } })))
  await page.goto(BASE + '/dashboard')
  await page.waitForURL('**/login', { timeout: 8000 })
  ok(true, 'session rejected by the server -> signed out and sent to /login')
  await ctx.close()
}

const relevant = problems.filter((p) => !/status of 40[134]|429|Failed to load resource/.test(p))
ok(relevant.length === 0, 'no console errors, page errors or CSP violations', '\n    ' + relevant.join('\n    '))

console.log(`\n${pass} passed, ${fail} failed`)
await browser.close()
server.close()
process.exit(fail ? 1 : 0)
