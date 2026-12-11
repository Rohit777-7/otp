import { createClient } from '@supabase/supabase-js'

/**
 * Supabase browser client.
 *
 * Only the project URL and the PUBLIC (publishable / anon) key belong here.
 * Never put the service-role / secret key in any VITE_* variable: everything
 * prefixed with VITE_ is bundled into the JavaScript sent to browsers.
 * All authorization is enforced by Row Level Security in the database.
 */
const url = resolveSupabaseUrl(import.meta.env.VITE_SUPABASE_URL)
const publicKey = String(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '',
).trim()

export const isSupabaseConfigured = Boolean(url && publicKey)

if (publicKey && /^sb_secret_/.test(publicKey)) {
  // Fail loudly rather than ship a secret key to every visitor.
  throw new Error(
    'A Supabase SECRET key was supplied to the browser. Use the publishable (anon) key instead.',
  )
}

if (import.meta.env.VITE_SUPABASE_URL && !url) {
  console.error(
    'VITE_SUPABASE_URL is not a valid URL. Expected something like https://your-project-ref.supabase.co ' +
      '(Supabase > Project Settings > Data API > Project URL). Sign-in is disabled until this is fixed.',
  )
}

export const supabase = isSupabaseConfigured
  ? createClient(url, publicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null

/**
 * Accepts the full project URL, or just the 20-character project ref
 * (expanded to https://<ref>.supabase.co). Returns null if invalid.
 */
function resolveSupabaseUrl(raw) {
  const value = String(raw ?? '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '')
  if (!value) return null
  if (/^[a-z0-9]{20}$/.test(value)) return `https://${value}.supabase.co`
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null
  } catch {
    return null
  }
}
