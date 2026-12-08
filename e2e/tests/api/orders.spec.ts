import { expect, test } from '@playwright/test'
import {
  type Order,
  type Quote,
  data,
  getCustomer,
  getOrder,
  moneyFields,
  placeOrder,
  postOrder,
  quote,
} from '../../support/api'
import { resetDatabase } from '../../support/backend'
import { API_URL } from '../../support/env'
import {
  DANA,
  FIRST_NEW_ORDER_ID,
  LABEL,
  NOAH,
  PRODUCTS,
  REFERENCE_CART,
  REFERENCE_QUOTE,
  THREE_VENDOR_CART,
  VENDOR_A,
  VENDOR_B,
  VENDOR_C,
} from '../../support/seed'

/**
 * POST /api/orders and GET /api/orders/{id}: one order, one sub-order per vendor, items with price
 * snapshots, all from the same pipeline as the quote (ASSIGNMENT backend 1–4, D-04, D-17, D-18, D-33).
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeEach(() => resetDatabase())

/** An order without its order-only keys: what a quote for the same cart returns (D-33). */
function asQuote(order: Order): Quote {
  return {
    customer: order.customer,
    currency: order.currency,
    subtotal: order.subtotal,
    discount_total: order.discount_total,
    total: order.total,
    discounts: order.discounts,
    sub_orders: order.sub_orders.map((subOrder) => ({
      vendor: subOrder.vendor,
      subtotal: subOrder.subtotal,
      discount_total: subOrder.discount_total,
      total: subOrder.total,
      items: subOrder.items,
    })),
  }
}

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/

test(
  'places the reference cart as one order with a sub-order per vendor, priced exactly as the quote',
  { tag: ['@A-BE1', '@A-BE2', '@A-BE3', '@A-BE4', '@D-04', '@D-09', '@D-33'] },
  async ({ request }) => {
    const quoted = await quote(request, REFERENCE_CART)
    const response = await postOrder(request, REFERENCE_CART)
    expect(response.status()).toBe(201)
    const order = await data<Order>(response)

    expect(order.id).toBe(FIRST_NEW_ORDER_ID)
    expect(order.placed_at).toMatch(ISO_UTC)
    expect(Math.abs(Date.parse(order.placed_at) - Date.now())).toBeLessThan(120_000)

    // The order is the quote plus its id, placed_at, and each sub-order's id and status.
    expect(asQuote(order)).toEqual(quoted)
    expect(order.sub_orders.map((subOrder) => subOrder.status)).toEqual(['pending', 'pending'])
    expect(order.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_A, VENDOR_B])
    expect(new Set(order.sub_orders.map((subOrder) => subOrder.id)).size).toBe(2)
    expect(quoted).toEqual(REFERENCE_QUOTE)
  },
)

test(
  'returns the same body from GET /api/orders/{id} as from the 201, with no Location header',
  { tag: ['@A-FE6', '@D-33', '@D-40', '@D-43'] },
  async ({ request }) => {
    const response = await postOrder(request, REFERENCE_CART)
    const placed = await data<Order>(response)

    expect(response.headers()['location']).toBeUndefined()
    expect(await getOrder(request, placed.id)).toEqual(placed)
  },
)

test(
  'has exactly the contract keys on an order, a sub-order and an item, and no order status',
  { tag: ['@D-23', '@D-33', '@D-40'] },
  async ({ request }) => {
    const order = await placeOrder(request, REFERENCE_CART)

    expect(Object.keys(order).sort()).toEqual(
      [
        'currency',
        'customer',
        'discount_total',
        'discounts',
        'id',
        'placed_at',
        'sub_orders',
        'subtotal',
        'total',
      ].sort(),
    )
    expect(Object.keys(order.customer).sort()).toEqual(['id', 'name'])
    for (const subOrder of order.sub_orders) {
      expect(Object.keys(subOrder).sort()).toEqual(
        ['discount_total', 'id', 'items', 'status', 'subtotal', 'total', 'vendor'].sort(),
      )
    }
    for (const amount of moneyFields(order)) expect(Number.isInteger(amount)).toBe(true)
    expect(order.currency).toBe('USD')
  },
)

test(
  'creates one sub-order per distinct vendor, each with exactly its own items',
  { tag: ['@A-BE4', '@A-BONUS-TESTS', '@D-20'] },
  async ({ request }) => {
    const order = await placeOrder(request, THREE_VENDOR_CART)

    expect(
      order.sub_orders.map((subOrder) => [
        subOrder.vendor,
        subOrder.items.map((item) => item.product.name),
      ]),
    ).toEqual([
      [VENDOR_A, ['USB-C cable']],
      [VENDOR_B, ['Headphones']],
      [VENDOR_C, ['Desk lamp']],
    ])
    // 2 × 1000 − 200; 10000 − 1000; 3200.
    expect(order.sub_orders.map((subOrder) => subOrder.total)).toEqual([1800, 9000, 3200])
    expect(order.total).toBe(14000)
  },
)

test(
  'puts a single-vendor cart in a single sub-order',
  { tag: ['@A-BE4'] },
  async ({ request }) => {
    const order = await placeOrder(request, {
      customer_id: NOAH.id,
      items: [
        { product_id: PRODUCTS.notebook.id, quantity: 2 },
        { product_id: PRODUCTS.usbC.id, quantity: 1 },
      ],
    })

    expect(order.sub_orders).toHaveLength(1)
    expect(order.sub_orders[0]?.vendor).toEqual(VENDOR_A)
    expect(order.sub_orders[0]?.items.map((item) => item.product.name)).toEqual([
      'Notebook',
      'USB-C cable',
    ])
  },
)

test(
  'sends 9999 units of one product to its cheapest vendor in one line: offers have no stock limit',
  { tag: ['@D-21', '@D-50'] },
  async ({ request }) => {
    const order = await placeOrder(request, {
      customer_id: NOAH.id,
      items: [{ product_id: PRODUCTS.mouse.id, quantity: 9999 }],
    })

    // 9999 × 2750 = 27,497,250; category 10% = 2,749,725 beats quantity 5%.
    expect(order.sub_orders).toHaveLength(1)
    expect(order.sub_orders[0]?.vendor).toEqual(VENDOR_C)
    expect(order.sub_orders[0]?.items).toHaveLength(1)
    expect([order.subtotal, order.discount_total, order.total]).toEqual([
      27_497_250, 2_749_725, 24_747_525,
    ])
  },
)

test(
  'prices on the server and ignores any price the client sends',
  { tag: ['@D-09', '@D-17'] },
  async ({ request }) => {
    const response = await postOrder(request, {
      ...REFERENCE_CART,
      total: 1,
      subtotal: 1,
      items: REFERENCE_CART.items.map((item) => ({ ...item, unit_price: 1, vendor_id: 3 })),
    })
    expect(response.status()).toBe(201)
    const order = await data<Order>(response)

    expect(order.total).toBe(28785)
    expect(order.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_A, VENDOR_B])
  },
)

test(
  'counts only prior orders for loyalty: Noah’s first three get none, his fourth gets 5%',
  { tag: ['@A-BONUS-LOYALTY', '@D-07', '@D-18'] },
  async ({ request }) => {
    const mug = { customer_id: NOAH.id, items: [{ product_id: PRODUCTS.mug.id, quantity: 1 }] }

    for (const ordersBefore of [0, 1, 2]) {
      expect(await getCustomer(request, NOAH.id)).toMatchObject({
        orders_count: ordersBefore,
        is_loyal: false,
      })
      const order = await placeOrder(request, mug)
      expect(order.discounts).toEqual([])
      expect(order.total).toBe(1200)
    }

    expect(await getCustomer(request, NOAH.id)).toMatchObject({ orders_count: 3, is_loyal: true })
    const fourth = await placeOrder(request, mug)
    // 1200 × 5% = 60.
    expect(fourth.discounts).toEqual([
      { rule_key: 'loyalty', label: LABEL.loyalty, scope: 'order', amount: 60 },
    ])
    expect(fourth.total).toBe(1140)
    expect(await getCustomer(request, NOAH.id)).toMatchObject({ orders_count: 4, is_loyal: true })
  },
)

test(
  'adds each placed order to the customer’s order count',
  { tag: ['@D-07', '@D-46'] },
  async ({ request }) => {
    await placeOrder(request, REFERENCE_CART)
    expect(await getCustomer(request, DANA.id)).toMatchObject({ orders_count: 4, is_loyal: true })
    expect(await getCustomer(request, NOAH.id)).toMatchObject({ orders_count: 0, is_loyal: false })
  },
)

test(
  'serves the three seeded prior orders: one product each, no discounts, already notified',
  { tag: ['@D-39'] },
  async ({ request }) => {
    const seeded = [
      { id: 1, product: 'Notebook', vendor: VENDOR_A, total: 500, daysAgo: 21 },
      { id: 2, product: 'Coffee mug', vendor: VENDOR_B, total: 1200, daysAgo: 14 },
      { id: 3, product: 'Desk lamp', vendor: VENDOR_C, total: 3200, daysAgo: 7 },
    ]

    for (const expected of seeded) {
      const order = await getOrder(request, expected.id)
      expect(order.customer).toEqual({ id: DANA.id, name: DANA.name })
      expect([order.subtotal, order.discount_total, order.total]).toEqual([
        expected.total,
        0,
        expected.total,
      ])
      expect(order.discounts).toEqual([])
      expect(order.sub_orders).toHaveLength(1)
      expect(order.sub_orders[0]).toMatchObject({
        vendor: expected.vendor,
        status: 'notified',
        total: expected.total,
      })
      expect(
        order.sub_orders[0]?.items.map((item) => [
          item.product.name,
          item.quantity,
          item.unit_price,
        ]),
      ).toEqual([[expected.product, 1, expected.total]])
      expect(order.placed_at).toMatch(ISO_UTC)
      const days = (Date.now() - Date.parse(order.placed_at)) / 86_400_000
      expect(Math.round(days)).toBe(expected.daysAgo)
    }
  },
)
