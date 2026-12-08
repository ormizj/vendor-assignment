import { expect, test } from '@playwright/test'
import {
  type Order,
  type ValidationError,
  data,
  getCustomer,
  getOrder,
  placeOrder,
  postOrder,
} from '../../support/api'
import { php, resetDatabase, rowCounts } from '../../support/backend'
import { API_URL } from '../../support/env'
import { DANA, FIRST_NEW_ORDER_ID, NOAH, PRODUCTS, REFERENCE_CART } from '../../support/seed'

/**
 * POST /api/orders with an Idempotency-Key (D-38): a repeat of the same cart replays the first order and
 * writes nothing; the same key with another cart is a 422; a key is only taken once its order commits.
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeEach(() => resetDatabase())

const CONFLICT = 'This Idempotency-Key was already used with a different cart.'

async function expectConflict(response: Awaited<ReturnType<typeof postOrder>>) {
  expect(response.status()).toBe(422)
  const body = (await response.json()) as ValidationError
  expect(body.errors).toEqual({ idempotency_key: [CONFLICT] })
}

test(
  'replays the first order for the same key and cart: 201, the same body, Idempotent-Replayed, nothing new',
  { tag: ['@A-FE5', '@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    const first = await postOrder(request, REFERENCE_CART, key)
    expect(first.status()).toBe(201)
    expect(first.headers()['idempotent-replayed']).toBeUndefined()
    const placed = await data<Order>(first)
    const afterFirst = rowCounts()
    expect(afterFirst.jobs).toBe(2)

    const repeat = await postOrder(request, REFERENCE_CART, key)

    expect(repeat.status()).toBe(201)
    expect(repeat.headers()['idempotent-replayed']).toBe('true')
    expect(await data<Order>(repeat)).toEqual(placed)
    expect(rowCounts()).toEqual(afterFirst)
    expect(await getCustomer(request, DANA.id)).toMatchObject({ orders_count: 4 })
  },
)

test(
  'places a new order on every request without a key, or with an empty one',
  { tag: ['@D-38'] },
  async ({ request }) => {
    const first = await placeOrder(request, REFERENCE_CART)
    const second = await placeOrder(request, REFERENCE_CART)
    const third = await placeOrder(request, REFERENCE_CART, '')
    const fourth = await placeOrder(request, REFERENCE_CART, '')

    expect([first.id, second.id, third.id, fourth.id]).toEqual([4, 5, 6, 7])
    expect(await getCustomer(request, DANA.id)).toMatchObject({ orders_count: 7 })
  },
)

test('ignores a key sent in the body', { tag: ['@D-38'] }, async ({ request }) => {
  const body = { ...REFERENCE_CART, idempotency_key: 'in-the-body' }
  const first = await postOrder(request, body)
  const second = await postOrder(request, body)

  expect(first.status()).toBe(201)
  expect(second.status()).toBe(201)
  expect(second.headers()['idempotent-replayed']).toBeUndefined()
  expect((await data<Order>(second)).id).toBe((await data<Order>(first)).id + 1)
})

test(
  'refuses the same key with a different cart, and writes nothing',
  { tag: ['@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    await placeOrder(request, REFERENCE_CART, key)
    const before = rowCounts()

    await expectConflict(
      await postOrder(
        request,
        { ...REFERENCE_CART, items: [{ product_id: PRODUCTS.usbC.id, quantity: 13 }] },
        key,
      ),
    )
    expect(rowCounts()).toEqual(before)
  },
)

test(
  'treats the same lines in another order as a different cart',
  { tag: ['@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    await placeOrder(request, REFERENCE_CART, key)

    await expectConflict(
      await postOrder(
        request,
        { ...REFERENCE_CART, items: [...REFERENCE_CART.items].reverse() },
        key,
      ),
    )
  },
)

test('refuses the same key for another customer', { tag: ['@D-38'] }, async ({ request }) => {
  const key = crypto.randomUUID()
  await placeOrder(request, REFERENCE_CART, key)

  await expectConflict(await postOrder(request, { ...REFERENCE_CART, customer_id: NOAH.id }, key))
})

test(
  'accepts a key of 255 characters and refuses one of 256',
  { tag: ['@D-38'] },
  async ({ request }) => {
    expect((await postOrder(request, REFERENCE_CART, 'k'.repeat(255))).status()).toBe(201)

    const before = rowCounts()
    const response = await postOrder(request, REFERENCE_CART, 'k'.repeat(256))
    expect(response.status()).toBe(422)
    expect(((await response.json()) as ValidationError).errors).toEqual({
      idempotency_key: [
        'The Idempotency-Key header field must not be greater than 255 characters.',
      ],
    })
    expect(rowCounts()).toEqual(before)
  },
)

test(
  'leaves a key free when its first attempt is refused, so the fixed cart can use it',
  { tag: ['@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    const refused = await postOrder(
      request,
      { ...REFERENCE_CART, items: [{ product_id: PRODUCTS.clock.id, quantity: 1 }] },
      key,
    )
    expect(refused.status()).toBe(422)

    const placed = await postOrder(request, REFERENCE_CART, key)
    expect(placed.status()).toBe(201)
    expect(placed.headers()['idempotent-replayed']).toBeUndefined()
    expect((await data<Order>(placed)).id).toBe(FIRST_NEW_ORDER_ID)
  },
)

test(
  'replays the stored amounts, not a new price, after a price change',
  { tag: ['@D-17', '@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    const placed = await placeOrder(request, REFERENCE_CART, key)
    php(
      `App\\Models\\VendorOffer::where('product_id', ${PRODUCTS.usbC.id})->get()->each->update(['price' => 1500]); return true;`,
    )

    const repeat = await postOrder(request, REFERENCE_CART, key)

    expect(repeat.status()).toBe(201)
    expect(repeat.headers()['idempotent-replayed']).toBe('true')
    expect(await data<Order>(repeat)).toEqual(placed)
    expect((await getOrder(request, placed.id)).total).toBe(28785)
  },
)

test(
  'still validates a repeat: a cart that is no longer orderable gets the 422, not the stored order',
  { tag: ['@D-26', '@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    await placeOrder(request, REFERENCE_CART, key)
    php(
      `App\\Models\\VendorOffer::where('product_id', ${PRODUCTS.notebook.id})->delete(); return true;`,
    )
    const before = rowCounts()

    const repeat = await postOrder(request, REFERENCE_CART, key)

    expect(repeat.status()).toBe(422)
    expect(((await repeat.json()) as ValidationError).errors).toEqual({
      'items.2.product_id': ['The product has no available offer.'],
    })
    expect(rowCounts()).toEqual(before)
  },
)
