import { supabase } from '../lib/supabase'
import { normalizeEmail } from '../lib/validation'

export const ACCESS_STATUS = {
  ADMIN: 'admin',
  APPROVED: 'approved',
  PENDING: 'pending',
  REJECTED: 'rejected',
  REVOKED: 'revoked',
  NONE: 'none',
  EXPIRED: 'expired',
}

const KNOWN = new Set(Object.values(ACCESS_STATUS))

function requireClient() {
  if (!supabase) {
    const err = new Error('Supabase is not configured')
    err.code = 'not_configured'
    throw err
  }
  return supabase
}

/**
 * Calls one of our Edge Functions and turns error responses into an Error
 * with a stable `code` (e.g. invalid_code, too_soon, rate_limited).
 */
async function callFunction(name, body) {
  const client = requireClient()
  const { data, error } = await client.functions.invoke(name, { body })
  if (!error) return data

  let payload = null
  const response = error.context
  if (response && typeof response.json === 'function') {
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
  }
  const err = new Error(payload?.error || error.message || 'function_error')
  err.code = payload?.error || (error.name === 'FunctionsFetchError' ? 'network' : 'function_error')
  err.status = response?.status
  err.retryAfter = payload?.retry_after
  if (err.code === 'origin_not_allowed' || err.code === 'server_misconfigured') {
    console.error(`[${name}] ${err.code}: check the Edge Function secrets (ALLOWED_ORIGINS, OTP_HASH_SECRET, ...).`)
  }
  throw err
}

/**
 * Asks for a sign-in code. The code is emailed to the site OWNER, never to the
 * visitor; the visitor must get it from the owner.
 */
export async function requestLoginCode(email) {
  return callFunction('request-code', { email: normalizeEmail(email) })
}

/** Verifies the code server-side; on success stores the returned session. */
export async function verifyLoginCode(email, code) {
  const data = await callFunction('verify-code', { email: normalizeEmail(email), code })
  const session = data?.session
  if (!session?.access_token || !session?.refresh_token) {
    const err = new Error('session_failed')
    err.code = 'session_failed'
    throw err
  }
  const { data: result, error } = await requireClient().auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  })
  if (error) throw error
  return result.session
}

/** Asks the database (not the browser) what this user may access. */
export async function fetchAccessStatus() {
  const client = requireClient()
  const { data, error } = await client.rpc('get_my_access_status')
  if (error) throw error
  return KNOWN.has(data) ? data : ACCESS_STATUS.NONE
}

export async function touchProfile() {
  if (!supabase) return
  await supabase.rpc('touch_my_profile')
}

export async function signOutEverywhere() {
  if (!supabase) return
  // 'global' revokes refresh tokens on every device; fall back to clearing
  // this browser if the network call fails so the user is never stuck.
  const { error } = await supabase.auth.signOut({ scope: 'global' })
  if (error) await supabase.auth.signOut({ scope: 'local' })
}

export function destinationFor(status) {
  switch (status) {
    case ACCESS_STATUS.ADMIN:
      return '/admin'
    case ACCESS_STATUS.APPROVED:
      return '/dashboard'
    case ACCESS_STATUS.REJECTED:
    case ACCESS_STATUS.REVOKED:
      return '/access-denied'
    case ACCESS_STATUS.EXPIRED:
      return '/login'
    default:
      return '/pending'
  }
}

export function hasMemberAccess(status) {
  return status === ACCESS_STATUS.APPROVED || status === ACCESS_STATUS.ADMIN
}
