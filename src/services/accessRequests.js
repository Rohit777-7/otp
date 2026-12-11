import { supabase } from '../lib/supabase'

/**
 * Submits a request via the database function (anonymous visitors have no
 * direct table access). The function answers the same way for new and
 * duplicate requests so it cannot be used to probe who is a member.
 */
export async function submitAccessRequest({ fullName, email, reason }) {
  if (!supabase) {
    const err = new Error('Supabase is not configured')
    err.code = 'not_configured'
    throw err
  }
  const { data, error } = await supabase.rpc('submit_access_request', {
    p_full_name: fullName,
    p_email: email,
    p_reason: reason,
  })
  if (error) throw error
  return data
}
