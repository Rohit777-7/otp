import { Link, useLocation } from 'react-router-dom'
import EmailLoginForm from '../components/auth/EmailLoginForm'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { getOtpEmail } from '../lib/otpSession'

export default function LoginPage() {
  useDocumentTitle('Sign in')
  const location = useLocation()
  const from = location.state?.from

  return (
    <PreviewShell>
      <div className="w-full max-w-md animate-fade-up">
        <PageHeading eyebrow="Members" title="Sign in">
          <p>Enter the email address your invitation was sent to. We will email you a one-time code; no password needed.</p>
        </PageHeading>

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
