import { expect, test } from '@playwright/test'
import { getOrder, getProducts, placeOrder, quote } from '../../support/api'
import { php, resetDatabase } from '../../support/backend'
import { API_URL } from '../../support/env'
import { DANA, PRODUCTS, REFERENCE_CART, VENDOR_A, VENDOR_C } from '../../support/seed'

/**
 * What happens when the catalogue changes. No endpoint edits offers, so these tests change them through
 * Eloquent, as an admin tool would, and the model observer still runs (D-04, D-17, D-29, D-35).
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeEach(() => resetDatabase())

function setPrice(productId: number, vendorId: number, price: number) {
  php(
    `App\\Models\\VendorOffer::where('product_id', ${productId})->where('vendor_id', ${vendorId})->firstOrFail()->update(['price' => ${price}]); return true;`,
  )
}

test(
  'prices the order when it is placed, not when it was quoted',
  { tag: ['@A-BE2', '@D-17'] },
  async ({ request }) => {
    const quoted = await quote(request, REFERENCE_CART)
    expect(quoted.total).toBe(28785)

    // Vendor B raises Headphones from 10000 to 10500: now a tie with A, who has held 10500 for 30 days.
    setPrice(PRODUCTS.headphones.id, 2, 10500)
    const order = await placeOrder(request, REFERENCE_CART)

    // Everything is now Vendor A: 10800 + (21000 − 2100) + 1500 = 31200; loyalty 1560 → 29640.
    expect(order.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_A])
    expect(order.total).toBe(29640)
    expect(order.total).not.toBe(quoted.total)
  },
)

test(
  'keeps the placed price and names on the order after the catalogue changes',
  { tag: ['@D-04', '@D-29'] },
  async ({ request }) => {
    const placed = await placeOrder(request, REFERENCE_CART)

    setPrice(PRODUCTS.usbC.id, 1, 1900)
    php(`
      App\\Models\\Product::find(${PRODUCTS.usbC.id})->update(['name' => 'USB-C cable, 2 m']);
      App\\Models\\Vendor::find(1)->update(['name' => 'Vendor Alpha']);
      App\\Models\\Category::where('slug', 'electronics')->first()->update(['name' => 'Gadgets']);
      return true;
    `)

    expect(await getOrder(request, placed.id)).toEqual(placed)
    // The catalogue does show the changes.
    const usbC = (await getProducts(request)).find((product) => product.id === PRODUCTS.usbC.id)
    expect(usbC?.name).toBe('USB-C cable, 2 m')
    expect(usbC?.category.name).toBe('Gadgets')
  },
)

test('reads the customer’s name live on an order', { tag: ['@D-29'] }, async ({ request }) => {
  const placed = await placeOrder(request, REFERENCE_CART)
  php(`App\\Models\\Customer::find(${DANA.id})->update(['name' => 'Dana Renamed']); return true;`)

  expect((await getOrder(request, placed.id)).customer).toEqual({
    id: DANA.id,
    name: 'Dana Renamed',
  })
})

test(
  'restarts an offer’s clock when its price changes, so it loses a tie it used to win',
  { tag: ['@A-BE2', '@D-35'] },
  async ({ request }) => {
    const notebook = async () =>
      (await getProducts(request)).find((product) => product.id === PRODUCTS.notebook.id)
    expect((await notebook())?.best_offer?.vendor).toEqual(VENDOR_A)

    // A raises its price and drops it back: it now matched C's 500 after C did.
    setPrice(PRODUCTS.notebook.id, 1, 600)
    setPrice(PRODUCTS.notebook.id, 1, 500)

    expect((await notebook())?.best_offer).toEqual({ vendor: VENDOR_C, unit_price: 500 })
    const order = await placeOrder(request, {
      customer_id: 2,
      items: [{ product_id: PRODUCTS.notebook.id, quantity: 1 }],
    })
    expect(order.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_C])
  },
)

test(
  'moves a product to a new cheapest vendor as soon as its price drops',
  { tag: ['@A-BE2', '@D-03'] },
  async ({ request }) => {
    setPrice(PRODUCTS.usbC.id, 3, 900)

    const result = await quote(request, {
      customer_id: 2,
      items: [{ product_id: PRODUCTS.usbC.id, quantity: 1 }],
    })
    expect(result.sub_orders.map((subOrder) => subOrder.vendor)).toEqual([VENDOR_C])
    expect(result.sub_orders[0]?.items[0]?.unit_price).toBe(900)
  },
)
