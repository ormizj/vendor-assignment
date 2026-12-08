import { expect, test } from '@playwright/test'
import { php, resetDatabase } from '../../support/backend'
import { API_URL } from '../../support/env'

/**
 * Errors are JSON, say what is missing without naming a model, and never leak a stack trace with
 * APP_DEBUG=false (70-api-contract.md; D-27, D-36, D-40).
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeAll(() => resetDatabase())
test.afterAll(() => resetDatabase())

test(
  'answers an unknown order with exactly "Order not found."',
  { tag: ['@D-27'] },
  async ({ request }) => {
    for (const id of ['999', '999999999999999999']) {
      const response = await request.get(`/api/orders/${id}`)
      expect(response.status()).toBe(404)
      expect(await response.json()).toEqual({ message: 'Order not found.' })
    }
  },
)

for (const path of [
  '/api/orders/abc',
  '/api/orders/9999999999999999999',
  '/api/orders/-1',
  '/api/nope',
]) {
  test(
    `answers ${path} with a JSON 404 that has no trace`,
    { tag: ['@D-27', '@D-36', '@D-40'] },
    async ({ request }) => {
      const response = await request.get(path)

      expect(response.status()).toBe(404)
      expect(response.headers()['content-type']).toContain('application/json')
      const body = (await response.json()) as Record<string, unknown>
      expect(Object.keys(body)).toEqual(['message'])
      expect(String(body['message'])).not.toMatch(/App\\|Models|Exception/)
    },
  )
}

test(
  'answers a JSON 404 for an unknown API route even without an Accept header',
  { tag: ['@D-36'] },
  async ({ playwright }) => {
    const bare = await playwright.request.newContext({ baseURL: API_URL })
    const response = await bare.get('/api/nope')

    expect(response.status()).toBe(404)
    expect(response.headers()['content-type']).toContain('application/json')
    expect(await response.text()).not.toContain('<html')
    await bare.dispose()
  },
)

test('answers a wrong method with JSON', { tag: ['@D-36'] }, async ({ request }) => {
  const response = await request.delete('/api/orders/1')

  expect(response.status()).toBe(405)
  expect(response.headers()['content-type']).toContain('application/json')
  expect(Object.keys((await response.json()) as object)).toEqual(['message'])
})

test(
  'reports a server failure as a bare 500 with no stack trace',
  { tag: ['@D-36', '@D-40'] },
  async ({ request }) => {
    php(`Illuminate\\Support\\Facades\\Schema::drop('order_item_discounts'); return true;`)

    const response = await request.get('/api/orders/1')

    expect(response.status()).toBe(500)
    const raw = await response.text()
    expect(JSON.parse(raw)).toEqual({ message: 'Server Error' })
    expect(raw).not.toMatch(/trace|exception|SQLSTATE|\.php/i)
    resetDatabase()
  },
)

test('keeps the health check at /up', { tag: ['@D-13'] }, async ({ request }) => {
  expect((await request.get('/up')).status()).toBe(200)
})
