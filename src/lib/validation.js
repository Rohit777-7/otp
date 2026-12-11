/**
 * Client-side validation. The database re-validates everything; this layer
 * exists for fast, friendly feedback only.
 */

// Pragmatic email check: one @, no spaces, a dot in the domain, sane TLD.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const LIMITS = {
  nameMin: 2,
  nameMax: 120,
  emailMax: 254,
  reasonMin: 20,
  reasonMax: 1000,
}

/** Lowercase + trim. Mirrors public.normalize_email() in the database. */
export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase()
}

export function isValidEmail(value) {
  const email = normalizeEmail(value)
  return email.length > 0 && email.length <= LIMITS.emailMax && EMAIL_RE.test(email)
}

/** Collapse internal whitespace and trim. */
export function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** Keeps newlines (for multi-line reasons) but trims and limits blank runs. */
export function cleanMultiline(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function validateEmailField(value) {
  if (!normalizeEmail(value)) return 'Please enter your email address.'
  if (!isValidEmail(value)) return 'Please enter a valid email address.'
  return null
}

export function validateAccessRequest({ fullName, email, reason }) {
  const errors = {}
  const name = cleanText(fullName)
  const why = cleanMultiline(reason)

  if (!name) errors.fullName = 'Please enter your full name.'
  else if (name.length < LIMITS.nameMin) errors.fullName = 'Your name looks too short.'
  else if (name.length > LIMITS.nameMax) errors.fullName = `Please keep your name under ${LIMITS.nameMax} characters.`

  const emailError = validateEmailField(email)
  if (emailError) errors.email = emailError

  if (!why) errors.reason = 'Please tell us a little about why you would like access.'
  else if (why.length < LIMITS.reasonMin) errors.reason = `Please write at least ${LIMITS.reasonMin} characters.`
  else if (why.length > LIMITS.reasonMax) errors.reason = `Please keep this under ${LIMITS.reasonMax} characters.`

  return {
    errors,
    isValid: Object.keys(errors).length === 0,
    values: { fullName: name, email: normalizeEmail(email), reason: why },
  }
}

/** Keeps only digits, capped at the OTP length. */
export function sanitizeOtp(value, length) {
  return String(value ?? '').replace(/\D/g, '').slice(0, length)
}
