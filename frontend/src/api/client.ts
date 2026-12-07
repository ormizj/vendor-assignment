import type { CartInput, Customer, Order, Product, Quote, ValidationErrors } from './types'

/**
 * The only module that calls fetch (60-react.md). Every path is relative, so the browser stays on the
 * SPA's origin and the Vite dev server forwards /api to Laravel (ASSESSMENTS.md D-30).
 */

export const NETWORK_ERROR_MESSAGE =
  'Could not reach the server. Check your connection and try again.'

/** A failed call. `status` is the HTTP status, or 0 when no response arrived. */
export class ApiError extends Error {
  readonly status: number
  readonly errors: ValidationErrors

  constructor(status: number, message: string, errors: ValidationErrors = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errors = errors
  }
}

/** Turns anything a request threw into an ApiError, for code that shows errors. */
export function asApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError(0, 'Something went wrong. Please try again.')
}

/** An aborted fetch rejects with a DOMException named AbortError. The name is checked, not the class,
 * because a test environment can have more than one DOMException. */
export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fallbackMessage(status: number): string {
  if (status === 404) return 'Not found.'
  if (status >= 500) return 'The server had a problem. Please try again.'
  return `The request failed (HTTP ${status}).`
}

/** Laravel's error body is `{ message, errors? }`; anything else gets a message from the status. */
function toApiError(status: number, body: unknown): ApiError {
  const message =
    isRecord(body) && typeof body.message === 'string' && body.message !== ''
      ? body.message
      : fallbackMessage(status)
  const errors: ValidationErrors = {}

  if (isRecord(body) && isRecord(body.errors)) {
    for (const [field, messages] of Object.entries(body.errors)) {
      if (Array.isArray(messages)) {
        errors[field] = messages.filter((item): item is string => typeof item === 'string')
      }
    }
  }

  return new ApiError(status, message, errors)
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  /** Sent as JSON. */
  body?: unknown
  headers?: Record<string, string>
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {}, signal } = options
  let response: Response

  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new ApiError(0, NETWORK_ERROR_MESSAGE)
  }

  const json = await readJson(response)

  if (!response.ok) throw toApiError(response.status, json)
  if (!isRecord(json) || !('data' in json)) {
    throw new ApiError(response.status, 'The server sent an unexpected response.')
  }

  // Responses are API Resources wrapped in `data` (D-40). The contract is the type; it isn't checked
  // again at runtime.
  return json.data as T
}

/** The parsed body, or null when it is empty or isn't JSON (a proxy's HTML error page, say). */
async function readJson(response: Response): Promise<unknown> {
  let text: string

  try {
    text = await response.text()
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new ApiError(0, NETWORK_ERROR_MESSAGE)
  }

  if (text === '') return null

  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export const api = {
  getProducts(signal?: AbortSignal): Promise<Product[]> {
    return request('/products', { signal })
  },

  getCustomers(signal?: AbortSignal): Promise<Customer[]> {
    return request('/customers', { signal })
  },

  /** A dry run of the pricing pipeline: nothing is saved (D-09). */
  quoteCart(input: CartInput, signal?: AbortSignal): Promise<Quote> {
    return request('/cart/quote', { method: 'POST', body: input, signal })
  },

  /**
   * Places the order. Send the same key with every attempt for one cart, so a retry after a timeout
   * returns the order the first attempt placed instead of placing a second one (D-38).
   */
  placeOrder(input: CartInput, idempotencyKey: string): Promise<Order> {
    return request('/orders', {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  },

  /** `id` is the digits from the URL; the API answers 404 for an id it doesn't know. */
  getOrder(id: string, signal?: AbortSignal): Promise<Order> {
    return request(`/orders/${encodeURIComponent(id)}`, { signal })
  },
}
