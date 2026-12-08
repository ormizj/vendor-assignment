import { afterEach, describe, expect, it, vi } from 'vitest'
import { referenceCart, referenceQuote } from '../test/fixtures'
import { ApiError, NETWORK_ERROR_MESSAGE, api } from './client'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Resolves with a Response, or rejects with anything else (fetch's network and abort failures). */
function mockFetch(outcome: Response | Error | DOMException) {
  const fetchMock = vi.fn<typeof fetch>()
  if (outcome instanceof Response) fetchMock.mockResolvedValue(outcome)
  else fetchMock.mockRejectedValue(outcome)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function caught(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api client', () => {
  it('unwraps the data envelope', async () => {
    mockFetch(jsonResponse(200, { data: referenceQuote }))

    await expect(api.quoteCart(referenceCart)).resolves.toEqual(referenceQuote)
  })

  it('posts the cart as JSON to a relative /api path', async () => {
    const fetchMock = mockFetch(jsonResponse(200, { data: referenceQuote }))

    await api.quoteCart(referenceCart)

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/cart/quote')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify(referenceCart))
    expect(init?.headers).toMatchObject({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    })
  })

  it('sends the Idempotency-Key header when placing an order', async () => {
    const fetchMock = mockFetch(jsonResponse(201, { data: referenceQuote }))

    await api.placeOrder(referenceCart, 'key-123')

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/orders')
    expect(init?.headers).toMatchObject({ 'Idempotency-Key': 'key-123' })
  })

  it('turns a 422 into an ApiError with the field errors', async () => {
    mockFetch(
      jsonResponse(422, {
        message: 'The product has no available offer.',
        errors: { 'items.1.product_id': ['The product has no available offer.'] },
      }),
    )

    const error = await caught(api.quoteCart(referenceCart))

    expect(error.status).toBe(422)
    expect(error.message).toBe('The product has no available offer.')
    expect(error.errors).toEqual({
      'items.1.product_id': ['The product has no available offer.'],
    })
  })

  it("keeps the API's 404 message", async () => {
    mockFetch(jsonResponse(404, { message: 'Order not found.' }))

    const error = await caught(api.getOrder('999'))

    expect(error.status).toBe(404)
    expect(error.message).toBe('Order not found.')
    expect(error.errors).toEqual({})
  })

  it('reports a network failure as status 0', async () => {
    mockFetch(new TypeError('Failed to fetch'))

    const error = await caught(api.getProducts())

    expect(error.status).toBe(0)
    expect(error.message).toBe(NETWORK_ERROR_MESSAGE)
  })

  it('gives a server error that is not JSON a readable message', async () => {
    mockFetch(new Response('<html>Bad Gateway</html>', { status: 502 }))

    const error = await caught(api.getCustomers())

    expect(error.status).toBe(502)
    expect(error.message).toBe('The server had a problem. Please try again.')
  })

  it('gives up on an order after 30 seconds, as a failure that is safe to retry', async () => {
    // A controller stands in for the 30-second timer, so the test doesn't wait for it.
    const timer = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal)
    // Like a browser's fetch, the mock rejects with the signal's reason when the signal aborts.
    const fetchMock = vi.fn<typeof fetch>(
      (_, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const placing = caught(api.placeOrder(referenceCart, 'key-123'))
    timer.abort(new DOMException('The operation timed out.', 'TimeoutError'))
    const error = await placing

    expect(timeout).toHaveBeenCalledWith(30_000)
    expect(fetchMock.mock.calls[0]![1]?.signal).toBe(timer.signal)
    // Status 0, like a lost connection: the review offers the retry with the same key (D-47).
    expect(error.status).toBe(0)
    expect(error.message).toBe("The server didn't answer within 30 seconds.")
  })

  it('reports an order whose response stops arriving after 30 seconds the same way', async () => {
    // The limit also covers reading the body: the headers arrived, the rest didn't.
    const response = jsonResponse(201, { data: referenceQuote })
    vi.spyOn(response, 'text').mockRejectedValue(
      new DOMException('The operation timed out.', 'TimeoutError'),
    )
    mockFetch(response)

    const error = await caught(api.placeOrder(referenceCart, 'key-123'))

    expect(error.status).toBe(0)
    expect(error.message).toBe("The server didn't answer within 30 seconds.")
  })

  it('rethrows an abort untouched, so callers can ignore it', async () => {
    mockFetch(new DOMException('The operation was aborted.', 'AbortError'))

    await expect(api.getProducts()).rejects.toMatchObject({ name: 'AbortError' })
  })
})
