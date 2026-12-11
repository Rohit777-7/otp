/**
 * Brand + copy configuration.
 *
 * Everything user-facing that identifies the brand lives here so the site can
 * be re-branded without touching components. Values can be overridden with
 * VITE_* environment variables (see .env.example).
 */
const env = import.meta.env

export const site = {
  name: env.VITE_SITE_NAME || 'Rational House',
  tagline: env.VITE_SITE_TAGLINE || 'Private Preview',
  description:
    env.VITE_SITE_DESCRIPTION ||
    'This residence is open by invitation only. Members may sign in with a one-time code sent to their email. Everyone else is welcome to request access.',
  contactEmail: env.VITE_CONTACT_EMAIL || '',
  footerNote: env.VITE_SITE_FOOTER || 'By invitation only',
}

export const authConfig = {
  /** Length of the email OTP configured in Supabase (Auth > Providers > Email). */
  otpLength: clampInt(env.VITE_OTP_LENGTH, 6, 6, 10),
  /** Shown to users. Keep equal to "Email OTP Expiration" in Supabase (seconds / 60). */
  otpExpiryMinutes: clampInt(env.VITE_OTP_EXPIRY_MINUTES, 10, 1, 1440),
  /** Seconds a visitor must wait before requesting another code. */
  resendCooldownSeconds: clampInt(env.VITE_OTP_RESEND_COOLDOWN, 60, 30, 600),
  /** How often (ms) the app re-checks the signed-in user's access status. */
  accessRecheckMs: 5 * 60 * 1000,
}

function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(value, 10)
  if (Number.isNaN(n)) return fallback
  return Math.min(max, Math.max(min, n))
}
