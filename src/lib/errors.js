/**
 * Translate Supabase / network errors into calm, safe, user-facing messages.
 * Raw error text is never shown to visitors: it can leak internals.
 */

const GENERIC = 'Something went wrong. Please try again in a moment.'

export function friendlyAuthError(error) {
  if (!error) return null
  const code = error.code || ''
  const status = error.status
  const message = String(error.message || '').toLowerCase()

  if (isNetworkError(error)) {
    return 'We could not reach the server. Please check your connection and try again.'
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || status === 429 || message.includes('rate limit')) {
    return 'Too many attempts. Please wait a few minutes before trying again.'
  }
  if (code === 'otp_expired' || message.includes('expired')) {
    return 'That code has expired or is no longer valid. Please request a new one.'
  }
  if (code === 'otp_disabled' || code === 'signup_disabled' || message.includes('signups not allowed')) {
    return 'Sign-in by email code is not available for this address. If you are new, please request access.'
  }
  if (code === 'email_address_invalid' || code === 'validation_failed' || message.includes('invalid email')) {
    return 'Please enter a valid email address.'
  }
  if (message.includes('invalid') && message.includes('token')) {
    return 'That code is not correct. Please check it and try again.'
  }
  if (code === 'session_expired' || code === 'refresh_token_not_found' || code === 'session_not_found') {
    return 'Your session has expired. Please sign in again.'
  }
  return GENERIC
}

/** Errors from the request-code / verify-code Edge Functions. */
export function friendlyCodeError(error) {
  if (!error) return null
  switch (error.code) {
    case 'network':
      return 'We could not reach the server. Please check your connection and try again.'
    case 'invalid_email':
      return 'Please enter a valid email address.'
    case 'too_soon':
      return `A code was requested moments ago. Please wait ${error.retryAfter || 60}s before asking for another.`
    case 'rate_limited':
      return 'Too many attempts. Please wait a while before trying again.'
    case 'invalid_code':
      return 'That code is not correct. Please check it and try again.'
    case 'code_expired':
      return 'That code has expired. Please request a new one.'
    case 'code_locked':
      return 'Too many incorrect attempts for this code. Please request a new one.'
    case 'email_failed':
      return 'We could not reach the owner just now. Please try again in a few minutes.'
    default:
      return friendlyAuthError(error)
  }
}

/** Errors raised by our own database functions use stable message keys. */
const DB_MESSAGES = {
  rate_limited: 'We have received several requests recently. Please try again later.',
  invalid_email: 'Please enter a valid email address.',
  invalid_name: 'Please enter your full name.',
  invalid_reason: 'Please tell us a little more about why you would like access.',
  not_authorized: 'You are not authorized to perform this action.',
  not_found: 'That record no longer exists. Please refresh and try again.',
  invalid_state: 'This request has already been handled. Please refresh.',
  cannot_revoke_admin: 'Administrators cannot be revoked here. Remove them from admin_users first.',
}

export function friendlyDbError(error) {
  if (!error) return null
  if (isNetworkError(error)) {
    return 'We could not reach the server. Please check your connection and try again.'
  }
  const key = String(error.message || '').trim()
  if (DB_MESSAGES[key]) return DB_MESSAGES[key]
  if (error.code === '42501' || error.code === 'PGRST301' || error.status === 401 || error.status === 403) {
    return 'Your session is not authorized for this action. Please sign in again.'
  }
  return GENERIC
}

export function isAuthExpiredError(error) {
  if (!error) return false
  return (
    error.status === 401 ||
    error.code === 'PGRST301' ||
    error.code === 'PGRST303' ||
    /jwt expired|invalid jwt/i.test(String(error.message || ''))
  )
}

function isNetworkError(error) {
  const msg = String(error?.message || '')
  return error?.name === 'AuthRetryableFetchError' || /failed to fetch|networkerror|load failed/i.test(msg)
}


