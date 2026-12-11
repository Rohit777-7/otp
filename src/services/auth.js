import { supabase } from '../lib/supabase'
import { normalizeEmail } from '../lib/validation'

export const ACCESS_STATUS = {
  ADMIN: 'admin',
  APPROVED: 'approved',
  PENDING: 'pending',
  REJECTED: 'rejected',
  REVOKED: 'revoked',
  NONE: 'none',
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

/** Sends a one-time code to the email. Creates the auth user on first use. */
export async function sendEmailOtp(email) {
  const client = requireClient()
  const { error } = await client.auth.signInWithOtp({
    email: normalizeEmail(email),
    options: {
      shouldCreateUser: true,
      // Only used if the email template contains a link instead of / as well as the code.
      emailRedirectTo: `${window.location.origin}/`,
    },
  })
  if (error) throw error
}

export async function verifyEmailOtp(email, token) {
  const client = requireClient()
  const { data, error } = await client.auth.verifyOtp({
    email: normalizeEmail(email),
    token,
    type: 'email',
  })
  if (error) throw error
  return data.session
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
    default:
      return '/pending'
  }
}

export function hasMemberAccess(status) {
  return status === ACCESS_STATUS.APPROVED || status === ACCESS_STATUS.ADMIN
}
