import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authConfig } from '../config/site'
import { isAuthExpiredError } from '../lib/errors'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { ACCESS_STATUS, fetchAccessStatus, signOutEverywhere, touchProfile } from '../services/auth'
import { AuthContext, SESSION_EXPIRED_KEY } from './auth-context'

/**
 * Holds the Supabase session and the user's access status.
 *
 * Access status always comes from the database (get_my_access_status) and is
 * re-checked on tab focus and on an interval, so revoked access takes effect
 * without a reload. It is stored together with the user id it belongs to, so
 * a stale status can never carry over to a different account. Even if this
 * state were tampered with in the browser, private data is protected by RLS.
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [initializing, setInitializing] = useState(isSupabaseConfigured)
  const [access, setAccess] = useState({ userId: null, status: null, error: null })
  const [statusLoading, setStatusLoading] = useState(false)
  const userId = session?.user?.id ?? null
  const requestSeq = useRef(0)

  // --- session lifecycle -----------------------------------------------------
  useEffect(() => {
    if (!supabase) return undefined
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session ?? null)
      setInitializing(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Keep this callback synchronous: awaiting Supabase calls in it can deadlock.
      setSession(nextSession ?? null)
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [])

  // --- access status -------------------------------------------------------
  const refreshAccess = useCallback(async () => {
    if (!supabase) return null
    const { data } = await supabase.auth.getSession()
    const current = data.session
    if (!current) return null

    const seq = ++requestSeq.current
    setStatusLoading(true)
    try {
      const status = await fetchAccessStatus()
      if (status === ACCESS_STATUS.EXPIRED) {
        // The database no longer accepts this session (too old, or signed out
        // elsewhere): clear it here too and tell the login page why.
        sessionStorage.setItem(SESSION_EXPIRED_KEY, '1')
        await supabase.auth.signOut({ scope: 'local' })
        return null
      }
      if (seq === requestSeq.current) setAccess({ userId: current.user.id, status, error: null })
      return status
    } catch (error) {
      if (isAuthExpiredError(error)) {
        // The session is no longer valid server-side: clear it locally.
        await supabase.auth.signOut({ scope: 'local' })
        return null
      }
      if (seq === requestSeq.current) {
        setAccess((prev) => ({
          userId: current.user.id,
          status: prev.userId === current.user.id ? prev.status : null,
          error,
        }))
      }
      return null
    } finally {
      if (seq === requestSeq.current) setStatusLoading(false)
    }
  }, [])

  // Load status whenever the signed-in user changes.
  useEffect(() => {
    if (!userId) return undefined
    const t = setTimeout(() => {
      refreshAccess()
      touchProfile().catch(() => {})
    }, 0)
    return () => clearTimeout(t)
  }, [userId, refreshAccess])

  // Re-validate on focus / visibility and periodically (revocation, expiry).
  useEffect(() => {
    if (!userId) return undefined
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshAccess()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(refreshAccess, authConfig.accessRecheckMs)
    return () => {
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(interval)
    }
  }, [userId, refreshAccess])

  const signOut = useCallback(async () => {
    requestSeq.current++
    await signOutEverywhere()
    setSession(null)
    setAccess({ userId: null, status: null, error: null })
  }, [])

  const mine = access.userId === userId && userId !== null
  const accessStatus = mine ? access.status : null
  const accessError = mine ? access.error : null

  const value = useMemo(
    () => ({
      configured: isSupabaseConfigured,
      session,
      user: session?.user ?? null,
      email: session?.user?.email ?? null,
      accessStatus,
      accessError,
      // True while there is a user but we don't yet know what they may access.
      loading: initializing || (Boolean(userId) && accessStatus === null && !accessError),
      statusLoading,
      refreshAccess,
      signOut,
    }),
    [session, userId, accessStatus, accessError, initializing, statusLoading, refreshAccess, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
