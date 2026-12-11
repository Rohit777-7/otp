import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import EmailLoginForm from '../components/auth/EmailLoginForm'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import Alert from '../components/ui/Alert'
import { SESSION_EXPIRED_KEY } from '../context/auth-context'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { getOtpEmail } from '../lib/otpSession'

export default function LoginPage() {
  useDocumentTitle('Sign in')
  const location = useLocation()
  const from = location.state?.from
  // Shown once after the server ends a session (too old, or signed out elsewhere).
  const [expired] = useState(() => sessionStorage.getItem(SESSION_EXPIRED_KEY) === '1')
  useEffect(() => {
    sessionStorage.removeItem(SESSION_EXPIRED_KEY)
  }, [])

  return (
    <PreviewShell>
      <div className="w-full max-w-md animate-fade-up">
        <PageHeading eyebrow="Members" title="Sign in">
          <p>Enter your email address and request a one-time code. The code is issued personally by the house; no password needed.</p>
        </PageHeading>

        {expired && (
          <Alert tone="info" className="mt-8">
            Your session has ended. Please sign in again.
          </Alert>
        )}

        <div className="mt-10">
          <EmailLoginForm from={from} initialEmail={location.state?.email || getOtpEmail()} />
        </div>

        <p className="mt-10 text-center text-sm text-muted">
          Not a member yet?{' '}
          <Link to="/request-access" className="text-gold underline-offset-4 transition-colors hover:text-cream hover:underline">
            Request access
          </Link>
        </p>
      </div>
    </PreviewShell>
  )
}
