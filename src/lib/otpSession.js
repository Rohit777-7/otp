/**
 * Remembers which email a code was sent to, so the verify page survives a
 * refresh. sessionStorage is per-tab and cleared when the tab closes.
 */
const EMAIL_KEY = 'otp:email'
export const OTP_COOLDOWN_KEY = 'otp:cooldown-until'

export function rememberOtpEmail(email) {
  sessionStorage.setItem(EMAIL_KEY, email)
}

export function getOtpEmail() {
  return sessionStorage.getItem(EMAIL_KEY) || ''
}

export function clearOtpSession() {
  sessionStorage.removeItem(EMAIL_KEY)
  sessionStorage.removeItem(OTP_COOLDOWN_KEY)
}
