import { ArrowLeft, Mail } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import OtpInput from '../components/ui/OtpInput'
import { authConfig } from '../config/site'
import { useCooldown } from '../hooks/useCooldown'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { friendlyAuthError } from '../lib/errors'
import { clearOtpSession, getOtpEmail, OTP_COOLDOWN_KEY, rememberOtpEmail } from '../lib/otpSession'
import { sendEmailOtp, verifyEmailOtp } from '../services/auth'

const MAX_ATTEMPTS = 5

export default function VerifyOtpPage() {
  useDocumentTitle('Enter your code')
  const location = useLocation()
  const navigate = useNavigate()
  const email = location.state?.email || getOtpEmail()
  const from = location.state?.from
  const length = authConfig.otpLength

  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [attempts, setAttempts] = useState(0)
  const [resending, setResending] = useState(false)
  const [cooldown, startCooldown] = useCooldown(OTP_COOLDOWN_KEY, authConfig.resendCooldownSeconds)
  const inputRef = useRef(null)
  const inFlight = useRef(false)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  if (!email) return <Navigate to="/login" replace />

  const lockedOut = attempts >= MAX_ATTEMPTS

  async function verify(token) {
    if (inFlight.current || lockedOut) return
    if (token.length !== length) {
      setError(`Please enter all ${length} digits.`)
      return
    }
    inFlight.current = true
    setVerifying(true)
    setError(null)
    setNotice(null)
    try {
      await verifyEmailOtp(email, token)
      clearOtpSession()
      setVerified(true)
      // The session now exists; the route guard redirects to the right place.
    } catch (err) {
      const next = attempts + 1
      setAttempts(next)
      setCode('')
      setError(
        next >= MAX_ATTEMPTS
          ? 'Too many incorrect attempts. Please request a new code.'
          : friendlyAuthError(err),
      )
      requestAnimationFrame(() => inputRef.current?.focus())
    } finally {
      inFlight.current = false
      setVerifying(false)
    }
  }

  async function resend() {
    if (cooldown > 0 || resending) return
    setResending(true)
    setError(null)
    setNotice(null)
    try {
      await sendEmailOtp(email)
      rememberOtpEmail(email)
      startCooldown()
      setAttempts(0)
      setCode('')
      setNotice('A new code is on its way. Codes from earlier emails will no longer work.')
      requestAnimationFrame(() => inputRef.current?.focus())
    } catch (err) {
      setError(friendlyAuthError(err))
    } finally {
      setResending(false)
    }
  }

  function switchEmail() {
    clearOtpSession()
    navigate('/login', { replace: true, state: { from } })
  }

  return (
    <PreviewShell>
      <div className="w-full max-w-md animate-fade-up">
        <div className="mb-8 flex justify-center">
          <span className="inline-flex size-12 items-center justify-center rounded-full border border-gold/40 text-gold">
            <Mail aria-hidden="true" strokeWidth={1.25} className="size-5" />
          </span>
        </div>

        <PageHeading eyebrow="Check your inbox" title="Enter your code">
          <p>
            We sent a {length}-digit code to <span className="break-all text-cream">{email}</span>. It expires in{' '}
            {authConfig.otpExpiryMinutes} minutes.
          </p>
        </PageHeading>

        <form
          className="mt-10"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            verify(code)
          }}
        >
          <OtpInput
            ref={inputRef}
            length={length}
            value={code}
            onChange={(v) => {
              setCode(v)
              if (error && !lockedOut) setError(null)
            }}
            onComplete={verify}
            disabled={verifying || verified || lockedOut}
            error={Boolean(error)}
          />

          <div className="mt-5 space-y-3" aria-live="polite">
            {error && <Alert tone="error">{error}</Alert>}
            {notice && <Alert tone="success">{notice}</Alert>}
            {verified && <Alert tone="success">Verified. Checking your access…</Alert>}
          </div>

          <Button
            type="submit"
            variant="primary"
            fullWidth
            className="mt-6"
            loading={verifying || verified}
            disabled={lockedOut || code.length !== length}
          >
            {verifying ? 'Verifying' : verified ? 'Signing in' : 'Verify and continue'}
          </Button>
        </form>

        <div className="mt-8 flex flex-col items-center gap-4 text-sm">
          <p className="text-muted">
            Didn&rsquo;t receive it? Check spam, or{' '}
            {cooldown > 0 ? (
              <span className="tabular-nums text-faint">resend in {cooldown}s</span>
            ) : (
              <button
                type="button"
                onClick={resend}
                disabled={resending}
                className="text-gold underline-offset-4 transition-colors hover:text-cream hover:underline disabled:opacity-50"
              >
                {resending ? 'sending…' : 'send a new code'}
              </button>
            )}
          </p>
          <button
            type="button"
            onClick={switchEmail}
            className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-faint transition-colors hover:text-cream"
          >
            <ArrowLeft aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
            Use a different email
          </button>
          <Link to="/" className="sr-only focus:not-sr-only">
            Back to home
          </Link>
        </div>
      </div>
    </PreviewShell>
  )
}
