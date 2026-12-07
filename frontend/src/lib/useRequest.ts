import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, asApiError, isAbortError } from '../api/client'

export interface RequestState<T> {
  /** The latest result. While a new request runs, the previous result stays here. */
  data: T | undefined
  /** The latest failure; cleared while a new request runs. */
  error: ApiError | undefined
  isLoading: boolean
  /** Runs the request again with the same key. */
  reload: () => void
}

interface Settled<T> {
  id: string
  data?: T
  error?: ApiError
}

/**
 * Loads `fetcher`'s result whenever `key` changes. A null key means there is nothing to load.
 *
 * - A new key aborts the request still running for the old one, so a slow, stale response can never
 *   overwrite a newer one.
 * - `delayMs` waits for the key to stop changing before calling the API (the live cart quote, D-44).
 * - The previous data stays visible while the next request runs; an error clears it.
 */
export function useRequest<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  { delayMs = 0 }: { delayMs?: number } = {},
): RequestState<T> {
  const [attempt, setAttempt] = useState(0)
  const [lastKey, setLastKey] = useState(key)
  const [settled, setSettled] = useState<Settled<T> | null>(null)

  // Every change of key is a new attempt, so a key that comes back (A → B → A, or A → none → A) is
  // loaded again instead of passing off the old result as fresh. React's pattern for adjusting state
  // when a value changes during render.
  if (key !== lastKey) {
    setLastKey(key)
    setAttempt((count) => count + 1)
  }

  const requestId = key === null ? null : `${attempt}:${key}`
  const load = useEffectEvent((signal: AbortSignal) => fetcher(signal))

  useEffect(() => {
    if (requestId === null) return

    const controller = new AbortController()
    const timer = setTimeout(() => {
      load(controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) setSettled({ id: requestId, data })
        },
        (error: unknown) => {
          if (controller.signal.aborted || isAbortError(error)) return
          setSettled({ id: requestId, error: asApiError(error) })
        },
      )
    }, delayMs)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [requestId, delayMs])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  const isLoading = requestId !== null && settled?.id !== requestId

  return {
    data: requestId === null ? undefined : settled?.data,
    error: requestId === null || isLoading ? undefined : settled?.error,
    isLoading,
    reload,
  }
}
