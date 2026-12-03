import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Tiny data hook (spec §12: no data-fetching library). Loads `loader()` whenever
 * `key` changes (a null key means "don't load"), and drops any response that
 * lost the race to a newer request.
 *
 *   const { status, data, error, reload } = useResource(`c:${id}`, () => getComplaint(id))
 *   reload({ quiet: true })   // background refresh: no loading state, errors ignored
 *
 * status: 'idle' | 'loading' | 'success' | 'error'
 */
export function useResource(key, loader) {
  const [state, setState] = useState({ key: null, status: 'idle', data: null, error: null })
  const loaderRef = useRef(loader)
  const seqRef = useRef(0)

  useEffect(() => {
    loaderRef.current = loader
  })

  const run = useCallback(
    ({ quiet = false, initial = false } = {}) => {
      if (key === null || key === undefined) return Promise.resolve()
      const seq = ++seqRef.current
      // The first load for a key is already reported as loading (derived below).
      if (!quiet && !initial) setState((prev) => ({ key, status: 'loading', data: prev.key === key ? prev.data : null, error: null }))
      return Promise.resolve()
        .then(() => loaderRef.current())
        .then((data) => {
          if (seq === seqRef.current) setState({ key, status: 'success', data, error: null })
        })
        .catch((error) => {
          if (seq !== seqRef.current) return
          if (quiet) return // keep showing what we have
          setState({ key, status: 'error', data: null, error })
        })
    },
    [key],
  )

  useEffect(() => {
    run({ initial: true })
  }, [run])

  const setData = useCallback(
    (updater) =>
      setState((prev) => ({ ...prev, data: typeof updater === 'function' ? updater(prev.data) : updater })),
    [],
  )

  // Until the effect for a new key runs, report it as loading (no stale flash).
  const current = state.key === key ? state : { key, status: key == null ? 'idle' : 'loading', data: null, error: null }
  return { ...current, reload: run, setData }
}
