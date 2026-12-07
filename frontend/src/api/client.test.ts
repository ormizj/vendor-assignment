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

  it('rethrows an abort untouched, so callers can ignore it', async () => {
    mockFetch(new DOMException('The operation was aborted.', 'AbortError'))

    await expect(api.getProducts()).rejects.toMatchObject({ name: 'AbortError' })
  })
})
