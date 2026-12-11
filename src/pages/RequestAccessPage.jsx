import { ArrowLeft, Check } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import ConfigNotice from '../components/ConfigNotice'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import TextField from '../components/ui/TextField'
import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { friendlyDbError } from '../lib/errors'
import { LIMITS, validateAccessRequest } from '../lib/validation'
import { submitAccessRequest } from '../services/accessRequests'

export default function RequestAccessPage() {
  useDocumentTitle('Request access')
  const { configured, email: sessionEmail } = useAuth()
  const location = useLocation()

  const [values, setValues] = useState({
    fullName: '',
    email: location.state?.email || sessionEmail || '',
    reason: '',
    website: '', // honeypot: real people never see or fill this
  })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [submittedEmail, setSubmittedEmail] = useState(null)

  function update(field) {
    return (e) => {
      setValues((v) => ({ ...v, [field]: e.target.value }))
      if (errors[field]) setErrors((x) => ({ ...x, [field]: undefined }))
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (submitting) return
    setFormError(null)

    const result = validateAccessRequest(values)
    setErrors(result.errors)
    if (!result.isValid) {
      const first = Object.keys(result.errors)[0]
      document.querySelector(`[name="${first}"]`)?.focus()
      return
    }
    if (!configured) return

    setSubmitting(true)
    try {
      if (!values.website) await submitAccessRequest(result.values)
      setSubmittedEmail(result.values.email)
    } catch (err) {
      setFormError(friendlyDbError(err))
    } finally {
      setSubmitting(false)
    }
  }

  if (submittedEmail) {
    return (
      <PreviewShell>
        <div className="w-full max-w-lg text-center animate-fade-up" role="status" aria-live="polite">
          <div className="mb-9 flex justify-center">
            <span className="relative inline-flex size-16 items-center justify-center rounded-full border border-gold/50 text-gold">
              <span className="absolute inset-1 rounded-full border border-gold/15" />
              <Check aria-hidden="true" strokeWidth={1.25} className="size-6 animate-fade-in [animation-delay:250ms]" />
            </span>
          </div>
          <PageHeading eyebrow="Request received" title="Thank you">
            <p>
              Your request is with our team. If it is approved, you will be able to sign in with{' '}
              <span className="break-all text-cream">{submittedEmail}</span> using a one-time code.
            </p>
            <p className="mt-4">Each request is reviewed personally, so please allow a little time.</p>
          </PageHeading>
          <div className="mt-11">
            <Button as={Link} to="/" variant="outline">
              Return to the house
            </Button>
          </div>
        </div>
      </PreviewShell>
    )
  }

  return (
    <PreviewShell>
      <div className="w-full max-w-lg animate-fade-up">
        <PageHeading eyebrow="By invitation" title="Request access">
          <p>Tell us a little about yourself. Every request is read and reviewed personally.</p>
        </PageHeading>

        <form onSubmit={handleSubmit} noValidate className="mt-10 space-y-3" aria-describedby={formError ? 'request-error' : undefined}>
          <TextField
            label="Full name"
            name="fullName"
            autoComplete="name"
            value={values.fullName}
            onChange={update('fullName')}
            error={errors.fullName}
            maxLength={LIMITS.nameMax}
            disabled={submitting}
            required
          />
          <TextField
            label="Email address"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={values.email}
            onChange={update('email')}
            error={errors.email}
            maxLength={LIMITS.emailMax}
            disabled={submitting}
            required
          />
          <TextField
            label="Why would you like access?"
            name="reason"
            multiline
            rows={5}
            value={values.reason}
            onChange={update('reason')}
            error={errors.reason}
            hint={`At least ${LIMITS.reasonMin} characters.`}
            maxLength={LIMITS.reasonMax}
            disabled={submitting}
            required
          />

          {/* Honeypot: hidden from people and assistive tech; bots tend to fill it. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Website
              <input tabIndex={-1} autoComplete="off" name="website" value={values.website} onChange={update('website')} />
            </label>
          </div>

          {!configured && <ConfigNotice />}
          {formError && (
            <div id="request-error">
              <Alert tone="error">{formError}</Alert>
            </div>
          )}

          <div className="pt-3">
            <Button type="submit" variant="primary" fullWidth loading={submitting} disabled={!configured}>
              {submitting ? 'Submitting' : 'Submit request'}
            </Button>
          </div>
        </form>

        <div className="mt-9 flex justify-center">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-faint transition-colors hover:text-cream"
          >
            <ArrowLeft aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
            Back
          </Link>
        </div>
      </div>
    </PreviewShell>
  )
}
