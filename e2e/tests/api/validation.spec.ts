import { type APIRequestContext, expect, test } from '@playwright/test'
import type { ValidationError } from '../../support/api'
import { resetDatabase, rowCounts } from '../../support/backend'
import { API_URL } from '../../support/env'
import { CAP_MESSAGE, NOAH, OVER_CAP_CART, PRODUCTS, UNDER_CAP_CART } from '../../support/seed'

/**
 * Every cart the API must refuse, on both endpoints, with Laravel's error shape and the exact message
 * (70-api-contract.md; D-14, D-21, D-26, D-28, D-34, D-36, D-37). A refused order writes and queues nothing.
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeAll(() => resetDatabase())

const ENDPOINTS = ['/api/cart/quote', '/api/orders'] as const
const line = (product_id: unknown, quantity: unknown) => ({ product_id, quantity })
const usb = PRODUCTS.usbC.id

interface Case {
  name: string
  tags: string[]
  /** A JS value sent as JSON, or a raw JSON string (for 12.0, which JSON.stringify would turn into 12). */
  body: unknown
  errors: Record<string, string[]>
}

const CASES: Case[] = [
  {
    name: 'no customer',
    tags: ['@D-07'],
    body: { items: [line(usb, 1)] },
    errors: { customer_id: ['The customer id field is required.'] },
  },
  {
    name: 'an unknown customer',
    tags: ['@D-07'],
    body: { customer_id: 999, items: [line(usb, 1)] },
    errors: { customer_id: ['The selected customer id is invalid.'] },
  },
  {
    name: 'an unknown product',
    tags: ['@D-26'],
    body: { customer_id: NOAH.id, items: [line(999, 1)] },
    errors: { 'items.0.product_id': ['The selected items.0.product_id is invalid.'] },
  },
  {
    name: 'a product with no offers (Wall clock)',
    tags: ['@D-26'],
    body: { customer_id: NOAH.id, items: [line(PRODUCTS.clock.id, 1)] },
    errors: { 'items.0.product_id': ['The product has no available offer.'] },
  },
  {
    name: 'the same product twice, flagged on every copy and never merged',
    tags: ['@D-14'],
    body: { customer_id: NOAH.id, items: [line(usb, 6), line(usb, 5)] },
    errors: {
      'items.0.product_id': ['The items.0.product_id field has a duplicate value.'],
      'items.1.product_id': ['The items.1.product_id field has a duplicate value.'],
    },
  },
  {
    name: 'quantity 0',
    tags: ['@D-21'],
    body: { customer_id: NOAH.id, items: [line(usb, 0)] },
    errors: { 'items.0.quantity': ['The items.0.quantity field must be at least 1.'] },
  },
  {
    name: 'a negative quantity',
    tags: ['@D-21'],
    body: { customer_id: NOAH.id, items: [line(usb, -3)] },
    errors: { 'items.0.quantity': ['The items.0.quantity field must be at least 1.'] },
  },
  {
    name: 'quantity 10000, one over the cap',
    tags: ['@D-21'],
    body: { customer_id: NOAH.id, items: [line(usb, 10000)] },
    errors: { 'items.0.quantity': ['The items.0.quantity field must not be greater than 9999.'] },
  },
  {
    name: 'no quantity',
    tags: ['@D-21'],
    body: { customer_id: NOAH.id, items: [{ product_id: usb }] },
    errors: { 'items.0.quantity': ['The items.0.quantity field is required.'] },
  },
  {
    name: 'a fractional quantity',
    tags: ['@D-21', '@D-37'],
    body: { customer_id: NOAH.id, items: [line(usb, 1.5)] },
    errors: { 'items.0.quantity': ['The items.0.quantity field must be an integer.'] },
  },
  {
    name: 'a quantity sent as the string "12"',
    tags: ['@D-37'],
    body: { customer_id: NOAH.id, items: [line(usb, '12')] },
    errors: { 'items.0.quantity': ['The items.0.quantity field must be an integer.'] },
  },
  {
    name: 'a quantity sent as the string "0", with one message, not two',
    tags: ['@D-37'],
    body: { customer_id: NOAH.id, items: [line(usb, '0')] },
    errors: { 'items.0.quantity': ['The items.0.quantity field must be an integer.'] },
  },
  {
    name: 'a quantity sent as the float 12.0',
    tags: ['@D-37'],
    body: `{"customer_id":${NOAH.id},"items":[{"product_id":${usb},"quantity":12.0}]}`,
    errors: { 'items.0.quantity': ['The items.0.quantity field must be an integer.'] },
  },
  {
    name: 'true for the customer, the product and the quantity',
    tags: ['@D-37'],
    body: { customer_id: true, items: [line(true, true)] },
    errors: {
      customer_id: ['The customer id field must be an integer.'],
      'items.0.product_id': ['The items.0.product_id field must be an integer.'],
      'items.0.quantity': ['The items.0.quantity field must be an integer.'],
    },
  },
  {
    name: 'ids sent as strings',
    tags: ['@D-37'],
    body: { customer_id: '2', items: [line('3', 1)] },
    errors: {
      customer_id: ['The customer id field must be an integer.'],
      'items.0.product_id': ['The items.0.product_id field must be an integer.'],
    },
  },
  {
    name: 'no items',
    tags: ['@D-41'],
    body: { customer_id: NOAH.id },
    errors: { items: ['The items field is required.'] },
  },
  {
    name: 'an empty items list',
    tags: ['@D-41'],
    body: { customer_id: NOAH.id, items: [] },
    errors: { items: ['The items field is required.'] },
  },
  {
    name: 'items sent as a JSON object',
    tags: ['@D-37'],
    body: { customer_id: NOAH.id, items: { first: line(usb, 1) } },
    errors: { items: ['The items field must be a list.'] },
  },
  {
    name: 'items sent as a string',
    tags: ['@D-37'],
    body: { customer_id: NOAH.id, items: 'USB-C cable' },
    errors: { items: ['The items field must be an array.'] },
  },
  {
    name: 'a subtotal one cent over $999,999.99',
    tags: ['@D-28'],
    body: OVER_CAP_CART,
    errors: { items: [CAP_MESSAGE] },
  },
]

function send(
  request: APIRequestContext,
  endpoint: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return typeof body === 'string'
    ? request.post(endpoint, {
        data: body,
        headers: { 'Content-Type': 'application/json', ...headers },
      })
    : request.post(endpoint, { data: body as object, headers })
}

for (const endpoint of ENDPOINTS) {
  test.describe(`POST ${endpoint} refuses`, () => {
    for (const testCase of CASES) {
      test(testCase.name, { tag: testCase.tags }, async ({ request }) => {
        const before = rowCounts()
        const response = await send(request, endpoint, testCase.body)

        expect(response.status()).toBe(422)
        expect(response.headers()['content-type']).toContain('application/json')
        const body = (await response.json()) as ValidationError
        expect(Object.keys(body).sort()).toEqual(['errors', 'message'])
        expect(body.errors).toEqual(testCase.errors)
        if (endpoint === '/api/orders') expect(rowCounts()).toEqual(before)
      })
    }

    test('a cart of 501 lines', { tag: ['@D-34'] }, async ({ request }) => {
      const before = rowCounts()
      const items = Array.from({ length: 501 }, (_, index) => line(index + 1, 1))
      const response = await send(request, endpoint, { customer_id: NOAH.id, items })
      expect(rowCounts()).toEqual(before)

      expect(response.status()).toBe(422)
      const body = (await response.json()) as ValidationError
      expect(body.errors['items']).toEqual(['The items field must not have more than 500 items.'])
    })

    test(
      'an invalid cart with no Accept header, still as JSON and never a redirect',
      { tag: ['@D-36'] },
      async ({ playwright }) => {
        const bare = await playwright.request.newContext({ baseURL: API_URL })
        const response = await bare.post(endpoint, {
          data: { customer_id: NOAH.id, items: [] },
          maxRedirects: 0,
        })

        expect(response.status()).toBe(422)
        expect(response.headers()['content-type']).toContain('application/json')
        await bare.dispose()
      },
    )
  })
}

test(
  'accepts a subtotal just under the cap: 9999 headphones and 9 cables is $999,990.00',
  { tag: ['@D-28'] },
  async ({ request }) => {
    const response = await request.post('/api/cart/quote', { data: UNDER_CAP_CART })
    expect(response.status()).toBe(200)
    const { data } = (await response.json()) as { data: { subtotal: number } }
    expect(data.subtotal).toBe(99_999_000)
  },
)

test(
  'accepts 9999 units of a line, and lets 500 lines past the size rule',
  { tag: ['@D-21', '@D-34'] },
  async ({ request }) => {
    const response = await request.post('/api/cart/quote', {
      data: { customer_id: NOAH.id, items: [line(PRODUCTS.notebook.id, 9999)] },
    })
    expect(response.status()).toBe(200)

    // 500 lines pass the size rule; the lines themselves fail, because only 8 products exist.
    const fiveHundred = Array.from({ length: 500 }, (_, index) => line(index + 1, 1))
    const big = await request.post('/api/cart/quote', {
      data: { customer_id: NOAH.id, items: fiveHundred },
    })
    expect(big.status()).toBe(422)
    const body = (await big.json()) as ValidationError
    expect(body.errors['items']).toBeUndefined()
    expect(body.errors['items.8.product_id']).toEqual([
      'The selected items.8.product_id is invalid.',
    ])
  },
)
