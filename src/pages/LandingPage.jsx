import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import EmailLoginForm from '../components/auth/EmailLoginForm'
import PreviewShell from '../components/layout/PreviewShell'
import Button from '../components/ui/Button'
import Ornament from '../components/ui/Ornament'
import { site } from '../config/site'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

export default function LandingPage() {
  useDocumentTitle()
  const emailRef = useRef(null)
  const formRef = useRef(null)
  const [highlight, setHighlight] = useState(false)

  function focusSignIn() {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    emailRef.current?.focus({ preventScroll: true })
    setHighlight(true)
    setTimeout(() => setHighlight(false), 1200)
  }

  return (
    <PreviewShell>
      <section aria-labelledby="brand-title" className="w-full max-w-2xl text-center">
        <p className="label-caps animate-fade-up text-gold">{site.tagline}</p>

        <h1
          id="brand-title"
          className="mt-7 animate-fade-up font-display text-[3.4rem] font-light leading-[0.95] tracking-[-0.015em] text-cream [animation-delay:90ms] sm:mt-8 sm:text-7xl md:text-[6.25rem]"
        >
          {site.name}
        </h1>

        <Ornament className="my-8 animate-fade-up [animation-delay:160ms] sm:my-10" />

        <p className="mx-auto max-w-md animate-fade-up text-[0.9375rem] leading-[1.8] text-muted [animation-delay:220ms]">
          {site.description}
        </p>

        <div className="mx-auto mt-10 grid max-w-md animate-fade-up grid-cols-1 gap-3 [animation-delay:300ms] sm:mt-11 sm:grid-cols-2">
          <Button variant="gold" onClick={focusSignIn} aria-controls="member-sign-in">
            I have access
          </Button>
          <Button as={Link} to="/request-access" variant="outline">
            Request access
          </Button>
        </div>

        <div className="mx-auto mt-11 max-w-md animate-fade-up [animation-delay:380ms] sm:mt-12">
          <div className="mb-8 flex items-center gap-4" aria-hidden="true">
            <span className="h-px flex-1 bg-line" />
            <span className="label-caps text-[0.625rem] text-faint">Member sign in</span>
            <span className="h-px flex-1 bg-line" />
          </div>
          <div
            id="member-sign-in"
            ref={formRef}
            className={`-m-4 p-4 transition-[box-shadow] duration-700 ease-luxe ${
              highlight ? 'shadow-[0_0_0_1px_rgb(216_180_111/0.35)]' : 'shadow-[0_0_0_1px_transparent]'
            }`}
          >
            <EmailLoginForm ref={emailRef} />
          </div>
        </div>
      </section>
    </PreviewShell>
  )
}
