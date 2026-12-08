import { expect, test } from '@playwright/test'
import { type Quote, getCustomers, moneyFields, postQuote, quote } from '../../support/api'
import { resetDatabase, rowCounts } from '../../support/backend'
import { API_URL } from '../../support/env'
import {
  DANA,
  LABEL,
  NOAH,
  PRODUCTS,
  REFERENCE_CART,
  REFERENCE_CART_NOAH,
  REFERENCE_QUOTE,
  THREE_RULE_CART,
  VENDOR_A,
  VENDOR_B,
  VENDOR_C,
} from '../../support/seed'

/**
 * POST /api/cart/quote: the whole pricing pipeline as a dry run (D-09). Lowest price per product, the
 * discount engine, vendor grouping, and nothing written (ASSIGNMENT backend 1–3, bonus discount rules).
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeAll(() => resetDatabase())

function line(result: Quote, productId: number) {
  const item = result.sub_orders
    .flatMap((subOrder) => subOrder.items)
    .find((candidate) => candidate.product.id === productId)
  if (item === undefined) throw new Error(`No line for product ${productId}`)
  return item
}

test.describe('the reference cart', () => {
  test(
    'prices Dana’s reference cart to the cent: 33500 − 4715 = 28785, Vendor A 11685, Vendor B 17100',
    { tag: ['@A-BE1', '@A-BE2', '@A-BE3', '@A-BONUS-DISCOUNTS', '@D-05', '@D-06', '@D-33'] },
    async ({ request }) => {
      expect(await quote(request, REFERENCE_CART)).toEqual(REFERENCE_QUOTE)
    },
  )

  test(
    'gives Noah, who is not loyal, the line discounts only: 30300',
    { tag: ['@A-BE3', '@D-06', '@D-07'] },
    async ({ request }) => {
      const result = await quote(request, REFERENCE_CART_NOAH)

      expect(result.customer).toEqual({ id: NOAH.id, name: NOAH.name })
      expect([result.subtotal, result.discount_total, result.total]).toEqual([33500, 3200, 30300])
      expect(result.discounts).toEqual([
        { rule_key: 'category', label: LABEL.category, scope: 'line', amount: 3200 },
      ])
      expect(result.sub_orders.map((subOrder) => [subOrder.vendor.name, subOrder.total])).toEqual([
        ['Vendor A', 12300],
        ['Vendor B', 18000],
      ])
      expect(JSON.stringify(result)).not.toContain('loyalty')
    },
  )

  test(
    'uses U+2212 MINUS SIGN in every discount label',
    { tag: ['@D-40'] },
    async ({ request }) => {
      const response = await postQuote(request, REFERENCE_CART)
      const raw = await response.text()

      // JSON escapes the minus sign as −; there is no ASCII hyphen-minus before a percentage.
      expect(raw).toContain('Electronics \\u221210%')
      expect(raw).toContain('Loyal customer \\u22125%')
      expect(raw).not.toMatch(/ -\d+%/)
    },
  )
})

test.describe('the discount rules', () => {
  test(
    'applies all three rules in one order, rounding loyalty half up and giving the leftover cent to the larger remainder',
    { tag: ['@A-BONUS-DISCOUNTS', '@D-06', '@D-24', '@D-31', '@D-33'] },
    async ({ request }) => {
      const result = await quote(request, THREE_RULE_CART)

      expect([result.subtotal, result.discount_total, result.total]).toEqual([15000, 1938, 13062])
      expect(result.discounts).toEqual([
        { rule_key: 'quantity', label: LABEL.quantity, scope: 'line', amount: 250 },
        { rule_key: 'loyalty', label: LABEL.loyalty, scope: 'order', amount: 688 },
        { rule_key: 'category', label: LABEL.category, scope: 'line', amount: 1000 },
      ])
      expect(
        line(result, PRODUCTS.notebook.id).discounts.map((discount) => discount.amount),
      ).toEqual([250, 238])
      expect(line(result, PRODUCTS.notebook.id).line_total).toBe(4512)
      expect(
        line(result, PRODUCTS.headphones.id).discounts.map((discount) => discount.amount),
      ).toEqual([1000, 450])
      expect(line(result, PRODUCTS.headphones.id).line_total).toBe(8550)
    },
  )

  test(
    'lets the category rule beat the quantity rule on 12 USB-C cables (1200 against 600)',
    { tag: ['@A-BONUS-DISCOUNTS', '@D-06', '@D-19'] },
    async ({ request }) => {
      const result = await quote(request, {
        customer_id: NOAH.id,
        items: [{ product_id: PRODUCTS.usbC.id, quantity: 12 }],
      })

      expect(line(result, PRODUCTS.usbC.id).discounts).toEqual([
        { rule_key: 'category', label: LABEL.category, scope: 'line', amount: 1200 },
      ])
    },
  )

  for (const [quantity, discount] of [
    [9, 0],
    [10, 200],
    [11, 220],
  ] as const) {
    test(
      `gives ${quantity} packs of pens ${discount === 0 ? 'no discount' : `the quantity discount (${discount}¢)`}`,
      { tag: ['@A-BONUS-DISCOUNTS', '@D-31'] },
      async ({ request }) => {
        const result = await quote(request, {
          customer_id: NOAH.id,
          items: [{ product_id: PRODUCTS.pens.id, quantity }],
        })
        const pens = line(result, PRODUCTS.pens.id)

        expect(result.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_C])
        expect(pens.line_subtotal).toBe(quantity * 400)
        expect(pens.discounts).toEqual(
          discount === 0
            ? []
            : [{ rule_key: 'quantity', label: LABEL.quantity, scope: 'line', amount: discount }],
        )
        expect(pens.line_total).toBe(quantity * 400 - discount)
      },
    )
  }

  test(
    'counts the quantity threshold per line, not across the cart (6 notebooks + 5 pens get nothing)',
    { tag: ['@D-31'] },
    async ({ request }) => {
      const result = await quote(request, {
        customer_id: NOAH.id,
        items: [
          { product_id: PRODUCTS.notebook.id, quantity: 6 },
          { product_id: PRODUCTS.pens.id, quantity: 5 },
        ],
      })

      expect([result.subtotal, result.discount_total, result.total]).toEqual([5000, 0, 5000])
      expect(result.discounts).toEqual([])
      expect(result.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_A, VENDOR_C])
    },
  )

  test(
    'gives a category discount on one electronics item, and loyalty on the discounted price (2750 → 2475 → 2351)',
    { tag: ['@A-BONUS-DISCOUNTS', '@D-06', '@D-24'] },
    async ({ request }) => {
      const result = await quote(request, {
        customer_id: DANA.id,
        items: [{ product_id: PRODUCTS.mouse.id, quantity: 1 }],
      })

      // 2750 × 10% = 275; (2750 − 275) × 5% = 123.75 → 124.
      expect(
        line(result, PRODUCTS.mouse.id).discounts.map((discount) => [
          discount.rule_key,
          discount.amount,
        ]),
      ).toEqual([
        ['category', 275],
        ['loyalty', 124],
      ])
      expect(result.total).toBe(2351)
    },
  )

  test(
    'gives no discount to Home products, and records no empty discount rows for them',
    { tag: ['@A-BONUS-DISCOUNTS'] },
    async ({ request }) => {
      const result = await quote(request, {
        customer_id: NOAH.id,
        items: [
          { product_id: PRODUCTS.lamp.id, quantity: 2 },
          { product_id: PRODUCTS.mug.id, quantity: 1 },
        ],
      })

      expect([result.subtotal, result.discount_total, result.total]).toEqual([7600, 0, 7600])
      for (const item of result.sub_orders.flatMap((subOrder) => subOrder.items)) {
        expect(item.discounts).toEqual([])
      }
    },
  )
})

test.describe('the quote’s shape and side effects', () => {
  test(
    'groups lines by vendor, sorted by vendor id, keeping cart order within a vendor',
    { tag: ['@A-BE4', '@D-20'] },
    async ({ request }) => {
      const result = await quote(request, {
        customer_id: NOAH.id,
        items: [
          { product_id: PRODUCTS.lamp.id, quantity: 1 },
          { product_id: PRODUCTS.headphones.id, quantity: 1 },
          { product_id: PRODUCTS.notebook.id, quantity: 1 },
          { product_id: PRODUCTS.mouse.id, quantity: 1 },
          { product_id: PRODUCTS.usbC.id, quantity: 1 },
        ],
      })

      expect(
        result.sub_orders.map((subOrder) => [
          subOrder.vendor.name,
          subOrder.items.map((item) => item.product.name),
        ]),
      ).toEqual([
        ['Vendor A', ['Notebook', 'USB-C cable']],
        ['Vendor B', ['Headphones']],
        ['Vendor C', ['Desk lamp', 'Wireless mouse']],
      ])
      expect(result.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([
        VENDOR_A,
        VENDOR_B,
        VENDOR_C,
      ])
    },
  )

  test(
    'leaves out the order-only keys rather than sending them as null',
    { tag: ['@D-33'] },
    async ({ request }) => {
      const result = await quote(request, REFERENCE_CART)

      expect(Object.keys(result).sort()).toEqual(
        [
          'currency',
          'customer',
          'discount_total',
          'discounts',
          'sub_orders',
          'subtotal',
          'total',
        ].sort(),
      )
      expect(Object.keys(result.customer).sort()).toEqual(['id', 'name'])
      for (const subOrder of result.sub_orders) {
        expect(Object.keys(subOrder).sort()).toEqual([
          'discount_total',
          'items',
          'subtotal',
          'total',
          'vendor',
        ])
        for (const item of subOrder.items) {
          expect(Object.keys(item).sort()).toEqual(
            [
              'discount_total',
              'discounts',
              'line_subtotal',
              'line_total',
              'product',
              'quantity',
              'unit_price',
            ].sort(),
          )
          for (const discount of item.discounts) {
            expect(Object.keys(discount).sort()).toEqual(['amount', 'label', 'rule_key', 'scope'])
          }
        }
      }
    },
  )

  test('carries every amount as integer cents, in USD', { tag: ['@D-02'] }, async ({ request }) => {
    const result = await quote(request, THREE_RULE_CART)

    expect(result.currency).toBe('USD')
    for (const amount of moneyFields(result)) {
      expect(Number.isInteger(amount)).toBe(true)
      expect(amount).toBeGreaterThanOrEqual(0)
    }
  })

  test(
    'writes nothing and queues nothing, even with an Idempotency-Key',
    { tag: ['@D-09', '@D-38'] },
    async ({ request }) => {
      const before = rowCounts()
      const customersBefore = await getCustomers(request)

      const first = await request.post('/api/cart/quote', {
        data: REFERENCE_CART,
        headers: { 'Idempotency-Key': 'quote-key' },
      })
      const second = await request.post('/api/cart/quote', {
        data: REFERENCE_CART_NOAH,
        headers: { 'Idempotency-Key': 'quote-key' },
      })

      // The quote ignores the header: the same key with another cart is no conflict.
      expect(first.status()).toBe(200)
      expect(second.status()).toBe(200)
      expect(rowCounts()).toEqual(before)
      expect(await getCustomers(request)).toEqual(customersBefore)
      expect((await request.get('/api/orders/4')).status()).toBe(404)
    },
  )
})
