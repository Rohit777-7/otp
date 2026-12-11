import { Hourglass, UserRoundPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { ACCESS_STATUS } from '../services/auth'

/**
 * Signed in, but not (yet) approved. Covers two cases:
 *  - pending: a request exists and awaits review
 *  - none:    this email has never requested access
 * When an admin approves, the next status check redirects automatically.
 */
export default function AccessPendingPage() {
  const { email, accessStatus, refreshAccess, statusLoading, signOut } = useAuth()
  const [checkedOnce, setCheckedOnce] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const isPending = accessStatus === ACCESS_STATUS.PENDING
  useDocumentTitle(isPending ? 'Under review' : 'No invitation found')

  const Icon = isPending ? Hourglass : UserRoundPlus

  return (
    <PreviewShell>
      <div className="w-full max-w-lg animate-fade-up">
        <div className="mb-8 flex justify-center">
          <span className="inline-flex size-12 items-center justify-center rounded-full border border-gold/40 text-gold">
            <Icon aria-hidden="true" strokeWidth={1.25} className="size-5" />
          </span>
        </div>

        {isPending ? (
          <PageHeading eyebrow="Access pending" title="Your request is under review">
            <p>
              You are signed in as <span className="break-all text-cream">{email}</span>. Your request is with our team;
              once it is approved, this page will open the house for you.
            </p>
          </PageHeading>
        ) : (
          <PageHeading eyebrow="Access" title="No invitation found">
            <p>
              <span className="break-all text-cream">{email}</span> is not on the guest list yet. If you would like to join,
              please request access.
            </p>
          </PageHeading>
        )}

        {checkedOnce && !statusLoading && isPending && (
          <div className="mt-8" aria-live="polite">
            <Alert tone="info">Still under review. Thank you for your patience.</Alert>
          </div>
        )}

        <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
          {isPending ? (
            <Button
              variant="gold"
              loading={statusLoading}
              onClick={async () => {
                await refreshAccess()
                setCheckedOnce(true)
              }}
            >
              Check again
            </Button>
          ) : (
            <Button as={Link} to="/request-access" state={{ email }} variant="gold">
              Request access
            </Button>
          )}
          <Button
            variant="ghost"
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
