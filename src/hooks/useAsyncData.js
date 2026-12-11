import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Runs `loader` whenever `key` changes (or reload() is called).
 * Keeps the previous data while reloading to avoid layout flicker and
 * ignores responses that arrive after a newer request started.
 */
export function useAsyncData(loader, key) {
  const loaderRef = useRef(loader)
  useEffect(() => {
    loaderRef.current = loader
  })

  const [nonce, setNonce] = useState(0)
  const requestKey = `${key}::${nonce}`
  const [state, setState] = useState({ key: null, data: undefined, error: null })

  useEffect(() => {
    let cancelled = false
    Promise.resolve()
      .then(() => loaderRef.current())
      .then(
        (data) => !cancelled && setState({ key: requestKey, data, error: null }),
        (error) => !cancelled && setState((prev) => ({ key: requestKey, data: prev.data, error })),
      )
    return () => {
      cancelled = true
    }
  }, [requestKey])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  return {
    data: state.data,
    error: state.key === requestKey ? state.error : null,
    loading: state.key !== requestKey,
    initialLoading: state.key === null,
    reload,
  }
}
