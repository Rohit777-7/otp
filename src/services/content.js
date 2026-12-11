import { supabase } from '../lib/supabase'

/** RLS returns rows only while the caller's access is active. */
export async function fetchPrivateContent() {
  const { data, error } = await supabase
    .from('private_content')
    .select('id, slug, title, category, summary, body, published, sort_order, created_at')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function fetchMyProfile(userId) {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, created_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  return data
}
