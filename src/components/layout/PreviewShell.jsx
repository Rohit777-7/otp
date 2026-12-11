import { Link } from 'react-router-dom'
import { site } from '../../config/site'
import BrandMark from '../ui/BrandMark'

/**
 * Full-screen, centered layout used by every public page: dark warm
 * background, a thin inset frame, a monogram top-left, and a quiet footer.
 */
export default function PreviewShell({ children, headerRight = null }) {
  return (
    <div className="bg-atmosphere grain relative flex min-h-svh flex-col">
      <div aria-hidden="true" className="pointer-events-none absolute inset-3 z-0 border border-line/70 sm:inset-5" />

      <header className="relative z-10 flex items-center justify-between px-7 pt-7 sm:px-12 sm:pt-11">
        <Link to="/" className="rounded-full transition-opacity duration-300 hover:opacity-80" aria-label={`${site.name} home`}>
          <BrandMark size="sm" />
        </Link>
        {headerRight}
      </header>

      <main id="main" className="relative z-10 flex flex-1 items-center justify-center px-6 py-12 sm:px-10 sm:py-10">
        {children}
      </main>

      <footer className="relative z-10 flex flex-col items-center gap-2 px-8 pb-9 text-center sm:pb-12">
        <p className="label-caps text-[0.625rem] text-faint">
          {site.footerNote} <span aria-hidden="true" className="mx-2 text-gold/50">·</span> © {new Date().getFullYear()} {site.name}
        </p>
      </footer>
    </div>
  )
}
