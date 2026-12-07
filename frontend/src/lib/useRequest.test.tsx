import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { useRequest } from './useRequest'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('useRequest', () => {
  it('loads the data for a key', async () => {
    const { result } = renderHook(() => useRequest('a', () => Promise.resolve('A')))

    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.data).toBe('A'))
    expect(result.current.isLoading).toBe(false)
  })

  it('stays idle when the key is null', () => {
    const fetcher = vi.fn(() => Promise.resolve('A'))
    const { result } = renderHook(() => useRequest(null, fetcher))

    expect(result.current).toMatchObject({ data: undefined, error: undefined, isLoading: false })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('keeps the previous data while the next key loads, and ignores a stale response', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const responses: Record<string, Promise<string>> = {
      a: Promise.resolve('A'),
      b: first.promise,
      c: second.promise,
    }
    const { result, rerender } = renderHook(({ key }) => useRequest(key, () => responses[key]!), {
      initialProps: { key: 'a' },
    })
    await waitFor(() => expect(result.current.data).toBe('A'))

    rerender({ key: 'b' })
    rerender({ key: 'c' })
    expect(result.current).toMatchObject({ data: 'A', isLoading: true })

    second.resolve('C')
    await waitFor(() => expect(result.current).toMatchObject({ data: 'C', isLoading: false }))
    await act(async () => first.resolve('B, too late'))
    expect(result.current.data).toBe('C')
  })

  it('aborts the request for a key that changed', async () => {
    const signals: AbortSignal[] = []
    const { rerender } = renderHook(
      ({ key }) =>
        useRequest(key, (signal) => {
          signals.push(signal)
          return new Promise<string>(() => {})
        }),
      { initialProps: { key: 'a' } },
    )
    await waitFor(() => expect(signals).toHaveLength(1))

    rerender({ key: 'b' })

    expect(signals[0]!.aborted).toBe(true)
  })

  it('waits for the key to settle when given a delay', async () => {
    const fetcher = vi.fn((signal: AbortSignal) => Promise.resolve(signal.aborted))
    const { rerender } = renderHook(({ key }) => useRequest(key, fetcher, { delayMs: 30 }), {
      initialProps: { key: 'a' },
    })

    rerender({ key: 'b' })
    rerender({ key: 'c' })

    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
  })

  it('exposes a failure as an ApiError and clears the data', async () => {
    const { result } = renderHook(() =>
      useRequest('a', () => Promise.reject(new ApiError(500, 'Server Error'))),
    )

    await waitFor(() => expect(result.current.error?.message).toBe('Server Error'))
    expect(result.current.data).toBeUndefined()
  })

  it('runs the request again on reload', async () => {
    let calls = 0
    const { result } = renderHook(() => useRequest('a', () => Promise.resolve(++calls)))
    await waitFor(() => expect(result.current.data).toBe(1))

    act(() => result.current.reload())

    await waitFor(() => expect(result.current.data).toBe(2))
  })

  it('treats a key that comes back as a new request, not as already loaded', async () => {
    const pending = deferred<string>()
    let call = 0
    const { result, rerender } = renderHook(
      ({ key }) => useRequest(key, () => (++call === 1 ? Promise.resolve('A1') : pending.promise)),
      { initialProps: { key: 'a' as string | null } },
    )
    await waitFor(() => expect(result.current.data).toBe('A1'))

    rerender({ key: null })
    rerender({ key: 'a' })

    expect(result.current.isLoading).toBe(true)
    pending.resolve('A2')
    await waitFor(() => expect(result.current).toMatchObject({ data: 'A2', isLoading: false }))
  })
})
