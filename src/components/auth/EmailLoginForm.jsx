import { ArrowRight } from 'lucide-react'
import { forwardRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authConfig } from '../../config/site'
import { useAuth } from '../../hooks/useAuth'
import { useCooldown } from '../../hooks/useCooldown'
import { friendlyCodeError } from '../../lib/errors'
import { getOtpEmail, OTP_COOLDOWN_KEY, rememberOtpEmail } from '../../lib/otpSession'
import { normalizeEmail, validateEmailField } from '../../lib/validation'
import { requestLoginCode } from '../../services/auth'
import ConfigNotice from '../ConfigNotice'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import TextField from '../ui/TextField'

/**
 * Email -> "Request a code". The code is emailed to the site owner (never to
 * the visitor), then we move to /verify. A per-tab cooldown mirrors the
 * server's 60-second limit; the database enforces all rate limits.
 */
const EmailLoginForm = forwardRef(function EmailLoginForm({ from, initialEmail = '' }, inputRef) {
  const { configured } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState(initialEmail)
  const [fieldError, setFieldError] = useState(null)
  const [formError, setFormError] = useState(null)
  const [sending, setSending] = useState(false)
  const [cooldown, startCooldown] = useCooldown(OTP_COOLDOWN_KEY, authConfig.resendCooldownSeconds)

  async function handleSubmit(e) {
    e.preventDefault()
    if (sending) return
    setFormError(null)

    const error = validateEmailField(email)
    setFieldError(error)
    if (error) return
    if (!configured) return

    const normalized = normalizeEmail(email)

    // A code was just sent to this same address: go enter it instead of re-sending.
    if (cooldown > 0 && getOtpEmail() === normalized) {
      navigate('/verify', { state: { email: normalized, from } })
      return
    }
    if (cooldown > 0) {
      setFormError(`Please wait ${cooldown}s before requesting another code.`)
      return
    }

    setSending(true)
    try {
      await requestLoginCode(normalized)
      rememberOtpEmail(normalized)
      startCooldown()
      navigate('/verify', { state: { email: normalized, from } })
    } catch (err) {
      if (err.code === 'too_soon') {
        // A code for this email was requested moments ago (maybe in another tab).
        rememberOtpEmail(normalized)
        startCooldown(err.retryAfter)
        navigate('/verify', { state: { email: normalized, from } })
        return
      }
      setFormError(friendlyCodeError(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="w-full text-left">
      <TextField
        ref={inputRef}
        label="Email address"
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        value={email}
        maxLength={254}
        onChange={(e) => {
          setEmail(e.target.value)
          if (fieldError) setFieldError(null)
        }}
        error={fieldError}
        disabled={sending}
      />

      {!configured && <ConfigNotice />}
      {formError && <Alert tone="error" className="mb-4">{formError}</Alert>}

      <Button type="submit" variant="primary" fullWidth loading={sending} disabled={!configured} className="mt-1 group">
        {sending ? 'Requesting code' : 'Request a code'}
        {!sending && (
          <ArrowRight
            aria-hidden="true"
            strokeWidth={1.5}
            className="-mr-1 ml-1 inline size-3.5 transition-transform duration-500 ease-luxe group-hover:translate-x-1"
          />
        )}
      </Button>

      {cooldown > 0 && !sending && (
        <p className="mt-4 text-center text-xs text-faint" aria-live="polite">
          A code was requested recently. You can request another in {cooldown}s.
        </p>
      )}
    </form>
  )
})

export default EmailLoginForm
