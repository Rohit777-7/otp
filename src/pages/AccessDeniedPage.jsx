import { LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import Button from '../components/ui/Button'
import { site } from '../config/site'
import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { ACCESS_STATUS } from '../services/auth'

/** Rejected requests and revoked members. */
export default function AccessDeniedPage() {
  const { email, accessStatus, signOut } = useAuth()
  const [leaving, setLeaving] = useState(false)
  const revoked = accessStatus === ACCESS_STATUS.REVOKED
  useDocumentTitle(revoked ? 'Access ended' : 'Request not approved')

  return (
    <PreviewShell>
      <div className="w-full max-w-lg animate-fade-up">
        <div className="mb-8 flex justify-center">
          <span className="inline-flex size-12 items-center justify-center rounded-full border border-line-strong text-muted">
            <LockKeyhole aria-hidden="true" strokeWidth={1.25} className="size-5" />
          </span>
        </div>

        {revoked ? (
          <PageHeading eyebrow="Access" title="Your access has ended">
            <p>
              Access for <span className="break-all text-cream">{email}</span> is no longer active.
            </p>
          </PageHeading>
        ) : (
          <PageHeading eyebrow="Access" title="We are unable to offer access">
            <p>
              Thank you for your interest. Your request for <span className="break-all text-cream">{email}</span> was not
              approved at this time.
            </p>
          </PageHeading>
        )}

        {site.contactEmail && (
          <p className="mt-6 text-center text-sm text-muted">
            If you believe this is a mistake, please write to{' '}
            <a href={`mailto:${site.contactEmail}`} className="text-gold underline-offset-4 hover:underline">
              {site.contactEmail}
            </a>
            .
          </p>
        )}

        <div className="mt-10 flex justify-center">
          <Button
            variant="outline"
            loading={leaving}
            onClick={async () => {
              setLeaving(true)
              await signOut()
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    </PreviewShell>
  )
}
