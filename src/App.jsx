import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import FullScreenLoader from './components/layout/FullScreenLoader'
import { AuthProvider } from './context/AuthContext'
import AccessDeniedPage from './pages/AccessDeniedPage'
import AccessPendingPage from './pages/AccessPendingPage'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import NotFoundPage from './pages/NotFoundPage'
import RequestAccessPage from './pages/RequestAccessPage'
import VerifyOtpPage from './pages/VerifyOtpPage'
import { RedirectIfSignedIn, RequireAdmin, RequireMember, RequireStatus } from './routes/guards'
import { ACCESS_STATUS } from './services/auth'

// Signed-in areas are loaded on demand, keeping the public landing page light.
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'))

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ScrollToTop />
        <a
          href="#main"
          className="sr-only z-50 bg-gold px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <Suspense fallback={<FullScreenLoader label="Opening" />}>
          <Routes>
            {/* Public */}
            <Route path="/" element={<RedirectIfSignedIn><LandingPage /></RedirectIfSignedIn>} />
            <Route path="/login" element={<RedirectIfSignedIn><LoginPage /></RedirectIfSignedIn>} />
            <Route path="/verify" element={<RedirectIfSignedIn><VerifyOtpPage /></RedirectIfSignedIn>} />
            <Route path="/request-access" element={<RequestAccessPage />} />

            {/* Signed in, not (or no longer) approved */}
            <Route
              path="/pending"
              element={
                <RequireStatus allow={[ACCESS_STATUS.PENDING, ACCESS_STATUS.NONE]}>
                  <AccessPendingPage />
                </RequireStatus>
              }
            />
            <Route
              path="/access-denied"
              element={
                <RequireStatus allow={[ACCESS_STATUS.REJECTED, ACCESS_STATUS.REVOKED]}>
                  <AccessDeniedPage />
                </RequireStatus>
              }
            />

            {/* Approved members */}
            <Route path="/dashboard" element={<RequireMember><DashboardPage /></RequireMember>} />

            {/* Admins */}
            <Route path="/admin" element={<RequireAdmin><AdminDashboardPage /></RequireAdmin>} />

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}
