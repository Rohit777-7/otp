import { Navigate, useLocation } from 'react-router-dom'
import FullScreenLoader from '../components/layout/FullScreenLoader'
import AccessCheckError from '../components/AccessCheckError'
import { useAuth } from '../hooks/useAuth'
import { ACCESS_STATUS, destinationFor, hasMemberAccess } from '../services/auth'

/*
 * Route guards decide what to RENDER. They are not the security boundary:
 * private data is only ever returned by the database when RLS allows it.
 */

function useGate() {
  const auth = useAuth()
  const location = useLocation()
  const pending = auth.loading
  const failed = Boolean(auth.session) && auth.accessStatus === null && auth.accessError
  return { ...auth, location, pending, failed }
}

/** Approved members and admins. */
export function RequireMember({ children }) {
  const { configured, session, accessStatus, location, pending, failed } = useGate()
  if (!configured) return <Navigate to="/" replace />
  if (pending) return <FullScreenLoader />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (failed) return <AccessCheckError />
  if (!hasMemberAccess(accessStatus)) return <Navigate to={destinationFor(accessStatus)} replace />
  return children
}

/** Admins only. Database functions re-check admin rights on every call. */
export function RequireAdmin({ children }) {
  const { configured, session, accessStatus, location, pending, failed } = useGate()
  if (!configured) return <Navigate to="/" replace />
  if (pending) return <FullScreenLoader />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (failed) return <AccessCheckError />
  if (accessStatus !== ACCESS_STATUS.ADMIN) return <Navigate to={destinationFor(accessStatus)} replace />
  return children
}

/** Signed-in users whose status is one of `allow` (e.g. the pending page). */
export function RequireStatus({ allow, children }) {
  const { configured, session, accessStatus, pending, failed } = useGate()
  if (!configured) return <Navigate to="/" replace />
  if (pending) return <FullScreenLoader />
  if (!session) return <Navigate to="/login" replace />
  if (failed) return <AccessCheckError />
  if (!allow.includes(accessStatus)) return <Navigate to={destinationFor(accessStatus)} replace />
  return children
}

/**
 * Public sign-in pages. Once a session exists and its status is known, send
 * the user where they belong (or back to the page they originally asked for,
 * if they are allowed to see it).
 */
export function RedirectIfSignedIn({ children }) {
  const { session, accessStatus, location, pending, failed } = useGate()
  if (!session) return children
  if (pending) return <FullScreenLoader />
  if (failed) return <AccessCheckError />
  return <Navigate to={resolveTarget(accessStatus, location.state?.from)} replace />
}

function resolveTarget(status, from) {
  if (typeof from === 'string') {
    if (from.startsWith('/admin') && status === ACCESS_STATUS.ADMIN) return from
    if (from.startsWith('/dashboard') && hasMemberAccess(status)) return from
  }
  return destinationFor(status)
}
