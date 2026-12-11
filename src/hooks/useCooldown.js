import { useCallback, useEffect, useState } from 'react'

/**
 * Countdown persisted in sessionStorage so a refresh can't skip the wait.
 * Returns [secondsRemaining, start(seconds?)].
 */
export function useCooldown(storageKey, seconds) {
  const read = useCallback(() => {
    const until = Number(sessionStorage.getItem(storageKey) || 0)
    return Math.max(0, Math.ceil((until - Date.now()) / 1000))
  }, [storageKey])

  const [remaining, setRemaining] = useState(read)

  useEffect(() => {
    if (remaining <= 0) return undefined
    const id = setInterval(() => setRemaining(read()), 500)
    return () => clearInterval(id)
  }, [remaining, read])

  const start = useCallback(
    (override) => {
      const secs = Number(override) > 0 ? Number(override) : seconds
      sessionStorage.setItem(storageKey, String(Date.now() + secs * 1000))
      setRemaining(secs)
    },
    [storageKey, seconds],
  )

  return [remaining, start]
}
