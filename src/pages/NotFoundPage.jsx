import { Link } from 'react-router-dom'
import PageHeading from '../components/layout/PageHeading'
import PreviewShell from '../components/layout/PreviewShell'
import Button from '../components/ui/Button'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

export default function NotFoundPage() {
  useDocumentTitle('Not found')
  return (
    <PreviewShell>
      <div className="w-full max-w-lg animate-fade-up text-center">
        <p aria-hidden="true" className="mb-4 font-display text-8xl font-light lining-nums text-gold/25 sm:text-9xl">
          404
        </p>
        <PageHeading eyebrow="Not found" title="This door does not open">
          <p>The page you are looking for does not exist, or has been moved.</p>
        </PageHeading>
        <div className="mt-10">
          <Button as={Link} to="/" variant="outline">
            Return to the house
          </Button>
        </div>
      </div>
    </PreviewShell>
  )
}
