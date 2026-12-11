// Supabase Edge Function: verify-code
// ---------------------------------------------------------------------------
// A visitor submits { email, code }. The database checks it atomically
// (single use, 10-minute expiry, 5 attempts, IP/email throttling). On success
// we create a normal Supabase Auth session for that email and return it, so
// all Row Level Security, refresh, logout and expiry work as usual.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   OTP_HASH_SECRET         same value as request-code
//   ALLOWED_ORIGINS         same value as request-code
//   AUTO_APPROVE_ON_VERIFY  optional, default "true": a verified code grants
//                           access (unless the email was revoked)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Deploy with JWT verification OFF (visitors are not signed in yet).
// ---------------------------------------------------------------------------
import { createClient } from 'npm:@supabase/supabase-js@2'

const MAX_ATTEMPTS = 5
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function config() {
  const get = (k: string, fallback = '') => (Deno.env.get(k) ?? fallback).trim()
  return {
    supabaseUrl: get('SUPABASE_URL'),
    serviceKey: get('SUPABASE_SERVICE_ROLE_KEY'),
    hashSecret: get('OTP_HASH_SECRET'),
    autoApprove: get('AUTO_APPROVE_ON_VERIFY', 'true').toLowerCase() !== 'false',
    origins: get('ALLOWED_ORIGINS').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
  }
}

// ---------- HTTP helpers ----------
function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const ok = origin !== null && (allowed.includes('*') || allowed.includes(origin))
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function clientIp(req: Request): string | null {
  const h = req.headers
  const raw = h.get('cf-connecting-ip') ?? h.get('x-real-ip') ?? h.get('x-forwarded-for') ?? ''
  const ip = raw.split(',')[0].trim()
  return ip || null
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}

const RESULT_STATUS: Record<string, [number, string]> = {
  invalid: [400, 'invalid_code'],
  expired: [400, 'code_expired'],
  locked: [400, 'code_locked'],
  rate_limited: [429, 'rate_limited'],
}

// ---------- handler ----------
export async function handler(req: Request): Promise<Response> {
  const cfg = config()
  const origin = req.headers.get('origin')
  const cors = corsHeaders(origin, cfg.origins)
  const originAllowed = origin !== null && 'Access-Control-Allow-Origin' in cors

  if (req.method === 'OPTIONS') return new Response(null, { status: originAllowed ? 204 : 403, headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, cors)
  if (!originAllowed) return json(403, { error: 'origin_not_allowed' }, cors)

  if (!cfg.supabaseUrl || !cfg.serviceKey || cfg.hashSecret.length < 32) {
    console.error('verify-code misconfigured: check SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OTP_HASH_SECRET (>= 32 chars)')
    return json(500, { error: 'server_misconfigured' }, cors)
  }

  let email = ''
  let code = ''
  try {
    const text = await req.text()
    if (text.length > 2048) return json(413, { error: 'payload_too_large' }, cors)
    const body = JSON.parse(text)
    email = String(body?.email ?? '').trim().toLowerCase()
    code = String(body?.code ?? '').trim()
  } catch {
    return json(400, { error: 'invalid_request' }, cors)
  }
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return json(400, { error: 'invalid_email' }, cors)
  if (!/^\d{6}$/.test(code)) return json(400, { error: 'invalid_code' }, cors)

  const clientOpts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const db = createClient(cfg.supabaseUrl, cfg.serviceKey, clientOpts)

  const ip = clientIp(req)
  const { data: result, error } = await db.rpc('login_code_verify', {
    p_email: email,
    p_code_hash: await hmacHex(cfg.hashSecret, `${email}:${code}`),
    p_ip_hash: ip ? await hmacHex(cfg.hashSecret, `ip:${ip}`) : null,
    p_max_attempts: MAX_ATTEMPTS,
    p_auto_approve: cfg.autoApprove,
  })
  if (error) {
    console.error('login_code_verify failed', error.message)
    return json(500, { error: 'server_error' }, cors)
  }
  if (result !== 'ok') {
    const [status, code] = RESULT_STATUS[result] ?? [400, 'invalid_code']
    return json(status, { error: code }, cors)
  }

  // Code accepted: mint a regular Supabase session for this email.
  try {
    const created = await db.auth.admin.createUser({ email, email_confirm: true })
    if (created.error && created.error.code !== 'email_exists' && created.error.status !== 422) {
      throw new Error(`createUser: ${created.error.message}`)
    }

    const link = await db.auth.admin.generateLink({ type: 'magiclink', email })
    const tokenHash = link.data?.properties?.hashed_token
    if (link.error || !tokenHash) throw new Error(`generateLink: ${link.error?.message ?? 'no token'}`)

    const sessionClient = createClient(cfg.supabaseUrl, cfg.serviceKey, clientOpts)
    const verified = await sessionClient.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
    const session = verified.data?.session
    if (verified.error || !session) throw new Error(`verifyOtp: ${verified.error?.message ?? 'no session'}`)

    return json(200, {
      ok: true,
      session: {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at,
      },
    }, cors)
  } catch (err) {
    console.error('session creation failed', err instanceof Error ? err.message : err)
    return json(500, { error: 'session_failed' }, cors)
  }
}

Deno.serve(handler)
