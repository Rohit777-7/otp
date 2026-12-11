import Alert from './ui/Alert'

/** Shown instead of a broken form when the Supabase env vars are missing. */
export default function ConfigNotice({ className = 'mb-4' }) {
  return (
    <Alert tone="info" className={className}>
      Sign-in is not connected yet. Add <code className="text-gold">VITE_SUPABASE_URL</code> and{' '}
      <code className="text-gold">VITE_SUPABASE_PUBLISHABLE_KEY</code> to <code className="text-gold">.env.local</code>{' '}
      (or to your Vercel project settings) and restart.
    </Alert>
  )
}
