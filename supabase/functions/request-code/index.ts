// Supabase Edge Function: request-code
// ---------------------------------------------------------------------------
// A visitor submits an email. We generate a 6-digit code, store only its keyed
// hash in the database, and email the code to the OWNER (never the visitor).
// The visitor must contact the owner to receive it.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   RESEND_API_KEY   Resend API key (re_...)
//   OWNER_EMAIL      where codes are sent (with Resend's test sender this must
//                    be the email address of your Resend account)
//   OTP_HASH_SECRET  long random string used to hash codes and IPs
//   ALLOWED_ORIGINS  comma-separated site origins, e.g.
//                    https://otp-rohit.vercel.app,http://localhost:5173
//   RESEND_FROM      optional, default onboarding@resend.dev
//   SITE_NAME        optional, default "Rational House"
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Deploy with JWT verification OFF (visitors are not signed in yet).
// ---------------------------------------------------------------------------
import { createClient } from 'npm:@supabase/supabase-js@2'

const CODE_TTL_SECONDS = 600
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function config() {
  const get = (k: string, fallback = '') => (Deno.env.get(k) ?? fallback).trim()
  return {
    supabaseUrl: get('SUPABASE_URL'),
    serviceKey: get('SUPABASE_SERVICE_ROLE_KEY'),
    resendKey: get('RESEND_API_KEY'),
    ownerEmail: get('OWNER_EMAIL').toLowerCase(),
    hashSecret: get('OTP_HASH_SECRET'),
    from: get('RESEND_FROM', 'onboarding@resend.dev'),
    siteName: get('SITE_NAME', 'Rational House'),
    resendUrl: get('RESEND_API_URL', 'https://api.resend.com/emails'),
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

// ---------- crypto ----------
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

/** Uniformly random 6-digit code (rejection sampling avoids modulo bias). */
function generateCode(): string {
  const limit = 4294000000 // largest multiple of 1,000,000 below 2^32
  const buf = new Uint32Array(1)
  do {
    crypto.getRandomValues(buf)
  } while (buf[0] >= limit)
  return String(buf[0] % 1000000).padStart(6, '0')
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

// ---------- owner email ----------
const STATUS_LABEL: Record<string, string> = {
  admin: 'Administrator',
  approved: 'Approved member',
  revoked: 'REVOKED: verifying will NOT restore access. Restore them in Admin first if intended.',
  pending: 'Has a pending access request (verifying approves it)',
  rejected: 'Request was rejected (verifying approves them)',
  unknown: 'Unknown: no request on file (verifying grants access)',
}

function ownerEmail(siteName: string, email: string, code: string, status: string, name: string | null, expiresAt: string) {
  const when = new Date(expiresAt).toUTCString()
  const who = name ? `${name} <${email}>` : email
  const statusText = STATUS_LABEL[status] ?? status
  const text =
    `${who} asked to sign in to ${siteName}.\n\n` +
    `Code: ${code}\n` +
    `Status: ${statusText}\n` +
    `Expires: ${when} (10 minutes, single use)\n\n` +
    `Only share this code if you recognise this person and want them to have access.\n` +
    `If you did not expect this, ignore this email; nobody can sign in without the code.`
  const html = `<!doctype html><html><body style="margin:0;background:#100c09;padding:32px 12px;font-family:Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#15110d;border:1px solid #302820;">
<tr><td style="padding:32px 32px 8px;text-align:center;">
<p style="margin:0 0 10px;font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#d8b46f;">Access code request</p>
<h1 style="margin:0;font-family:Georgia,serif;font-weight:normal;font-size:26px;color:#e8e1d7;">${escapeHtml(siteName)}</h1>
</td></tr>
<tr><td style="padding:16px 32px;font-size:15px;line-height:1.6;color:#b5aca3;text-align:center;">
<strong style="color:#e8e1d7;">${escapeHtml(who)}</strong><br>asked to sign in.</td></tr>
<tr><td align="center" style="padding:8px 32px 20px;">
<div style="display:inline-block;border:1px solid #d8b46f;padding:14px 24px;font-family:'Courier New',monospace;font-size:30px;letter-spacing:8px;color:#e8e1d7;background:#191512;">${code}</div>
</td></tr>
<tr><td style="padding:0 32px 8px;font-size:13px;line-height:1.7;color:#a39a91;">
<b style="color:#e8e1d7;">Status:</b> ${escapeHtml(statusText)}<br>
<b style="color:#e8e1d7;">Expires:</b> ${escapeHtml(when)} (single use)</td></tr>
<tr><td style="padding:12px 32px 32px;font-size:12px;line-height:1.7;color:#6f6760;">
Only share this code if you recognise this person and want them to have access. If you did not expect this, ignore it; nobody can sign in without the code.</td></tr>
</table></body></html>`
  return { subject: `${siteName}: sign-in code for ${email}`, text, html }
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

  const missing = ['supabaseUrl', 'serviceKey', 'resendKey', 'ownerEmail', 'hashSecret']
    .filter((k) => !cfg[k as keyof typeof cfg])
  if (missing.length || cfg.hashSecret.length < 32) {
    console.error('request-code misconfigured; missing or weak:', missing.join(', ') || 'OTP_HASH_SECRET (< 32 chars)')
    return json(500, { error: 'server_misconfigured' }, cors)
  }

  let email = ''
  try {
    const text = await req.text()
    if (text.length > 2048) return json(413, { error: 'payload_too_large' }, cors)
    email = String(JSON.parse(text)?.email ?? '').trim().toLowerCase()
  } catch {
    return json(400, { error: 'invalid_request' }, cors)
  }
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return json(400, { error: 'invalid_email' }, cors)

  const db = createClient(cfg.supabaseUrl, cfg.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  const code = generateCode()
  const codeHash = await hmacHex(cfg.hashSecret, `${email}:${code}`)
  const ip = clientIp(req)
  const ipHash = ip ? await hmacHex(cfg.hashSecret, `ip:${ip}`) : null

  const { data, error } = await db.rpc('login_code_issue', {
    p_email: email,
    p_code_hash: codeHash,
    p_ip_hash: ipHash,
    p_ttl_seconds: CODE_TTL_SECONDS,
  })
  if (error) {
    console.error('login_code_issue failed', error.message)
    return json(500, { error: 'server_error' }, cors)
  }

  const result = data?.result
  if (result === 'invalid_email') return json(400, { error: 'invalid_email' }, cors)
  if (result === 'too_soon') return json(429, { error: 'too_soon', retry_after: data.retry_after }, cors)
  if (result === 'rate_limited') return json(429, { error: 'rate_limited' }, cors)
  if (result !== 'ok') return json(500, { error: 'server_error' }, cors)

  const msg = ownerEmail(cfg.siteName, email, code, data.status ?? 'unknown', data.full_name ?? null, data.expires_at)
  try {
    const res = await fetch(cfg.resendUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${cfg.siteName} <${cfg.from}>`,
        to: [cfg.ownerEmail],
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      }),
    })
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`)
  } catch (err) {
    console.error('owner email failed', err instanceof Error ? err.message : err)
    await db.rpc('login_code_cancel', { p_id: data.id })
    return json(502, { error: 'email_failed' }, cors)
  }

  return json(200, { ok: true, expires_in: CODE_TTL_SECONDS }, cors)
}

Deno.serve(handler)
