import { useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import PageHeading from './layout/PageHeading'
import PreviewShell from './layout/PreviewShell'
import Button from './ui/Button'

/** Shown when we have a session but could not confirm access (e.g. offline). */
export default function AccessCheckError() {
  const { refreshAccess, signOut, statusLoading } = useAuth()
  const [leaving, setLeaving] = useState(false)

  return (
    <PreviewShell>
      <div className="w-full max-w-lg animate-fade-up">
        <PageHeading eyebrow="Connection" title="We couldn't confirm your access">
          <p>This is usually a brief network issue. Please check your connection and try again.</p>
        </PageHeading>
        <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
          <Button variant="primary" loading={statusLoading} onClick={() => refreshAccess()}>
            Try again
          </Button>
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
