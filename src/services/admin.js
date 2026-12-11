import { supabase } from '../lib/supabase'

/*
 * Admin data access. Every call here is authorized by the database:
 * SELECTs pass RLS only for admins, and every write goes through a
 * SECURITY DEFINER function that checks public.is_admin() server-side.
 * Hiding the admin UI from non-admins is a convenience, not the protection.
 */

const PAGE_SIZE = 200

/** Removes characters that have meaning in PostgREST filter syntax. */
function sanitizeSearch(term) {
  return String(term ?? '')
    .replace(/[,()*%\\:"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
}

export async function fetchAdminStats() {
  const { data, error } = await supabase.rpc('admin_get_stats')
  if (error) throw error
  return data
}

export async function fetchAccessRequests({ status = 'all', search = '' } = {}) {
  let query = supabase
    .from('access_requests')
    .select('id, full_name, email, reason, status, admin_note, reviewed_at, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)

  if (status !== 'all') query = query.eq('status', status)

  const term = sanitizeSearch(search)
  if (term) query = query.or(`full_name.ilike.*${term}*,email.ilike.*${term}*`)

  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

export async function fetchApprovedUsers({ status = 'active', search = '' } = {}) {
  let query = supabase
    .from('approved_emails')
    .select('email, full_name, status, approved_at, revoked_at, note, request_id')
    .order('approved_at', { ascending: false })
    .limit(PAGE_SIZE)

  if (status !== 'all') query = query.eq('status', status)

  const term = sanitizeSearch(search)
  if (term) query = query.or(`full_name.ilike.*${term}*,email.ilike.*${term}*`)

  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

export async function fetchAdminEmails() {
  const { data, error } = await supabase.from('admin_users').select('email')
  if (error) throw error
  return new Set((data ?? []).map((r) => r.email))
}

async function call(fn, args) {
  const { error } = await supabase.rpc(fn, args)
  if (error) throw error
}

export const approveRequest = (id, note) =>
  call('admin_approve_request', { p_request_id: id, p_note: note || null })

export const rejectRequest = (id, note) =>
  call('admin_reject_request', { p_request_id: id, p_note: note || null })

export const grantAccess = (email, fullName, note) =>
  call('admin_grant_access', { p_email: email, p_full_name: fullName || null, p_note: note || null })

export const revokeAccess = (email, note) =>
  call('admin_revoke_access', { p_email: email, p_note: note || null })
