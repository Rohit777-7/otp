import { LogOut } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { ACCESS_STATUS } from '../../services/auth'
import BrandMark from '../ui/BrandMark'
import Spinner from '../ui/Spinner'

function navClass({ isActive }) {
  return [
    'label-caps relative py-2 text-[0.625rem] transition-colors duration-300',
    isActive ? 'text-gold' : 'text-muted hover:text-cream',
  ].join(' ')
}

/** Layout for signed-in, approved areas (member dashboard + admin). */
export default function AppShell({ children }) {
  const { email, accessStatus, signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const navigate = useNavigate()
  const isAdmin = accessStatus === ACCESS_STATUS.ADMIN

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      navigate('/', { replace: true })
    }
  }

  return (
    <div className="bg-atmosphere grain min-h-svh">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex h-18 max-w-6xl items-center justify-between gap-6 px-5 sm:px-8">
          <Link to="/dashboard" className="shrink-0 transition-opacity duration-300 hover:opacity-80">
            <BrandMark size="sm" withName className="[&>span:last-child]:hidden sm:[&>span:last-child]:inline" />
          </Link>

          <nav aria-label="Main" className="flex items-center gap-6 sm:gap-9">
            <NavLink to="/dashboard" className={navClass}>
              Members
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={navClass}>
                Admin
              </NavLink>
            )}
          </nav>

          <div className="flex items-center gap-4">
            <span className="hidden max-w-48 truncate text-xs text-faint md:inline" title={email ?? ''}>
              {email}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="group inline-flex h-9 items-center gap-2 border border-line px-3 text-[0.625rem] font-medium uppercase tracking-[0.2em] text-muted transition-colors duration-300 hover:border-gold/60 hover:text-cream disabled:opacity-50"
            >
              {signingOut ? <Spinner className="size-3" /> : <LogOut aria-hidden="true" strokeWidth={1.5} className="size-3.5" />}
              <span className="hidden sm:inline">Sign out</span>
              <span className="sr-only sm:hidden">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="relative z-10 mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
        {children}
      </main>
    </div>
  )
}
