import { expect, test } from '@playwright/test'
import { getOrder, placeOrder, postOrder } from '../../support/api'
import { php, resetDatabase, rowCounts, runQueue } from '../../support/backend'
import { API_URL } from '../../support/env'
import { logOffset, vendorNotificationsSince } from '../../support/log'
import { PRODUCTS, REFERENCE_CART, THREE_VENDOR_CART } from '../../support/seed'

/**
 * NotifyVendorJob, end to end through the real database queue (ASSIGNMENT backend 5–6, D-08): one job per
 * sub-order, queued after the order commits, run by `php artisan queue:work`, logged to
 * storage/logs/laravel.log, and marking the sub-order notified.
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeEach(() => resetDatabase())

test(
  'queues one job per sub-order, and logs each vendor notification when the worker runs',
  { tag: ['@A-BE5', '@A-BE6', '@A-BONUS-TESTS', '@D-08'] },
  async ({ request }) => {
    const offset = logOffset()
    const order = await placeOrder(request, REFERENCE_CART)

    // Queued, not yet run: nothing logged, every sub-order pending.
    expect(rowCounts().jobs).toBe(2)
    expect(vendorNotificationsSince(offset)).toEqual([])
    expect(
      (await getOrder(request, order.id)).sub_orders.map((subOrder) => subOrder.status),
    ).toEqual(['pending', 'pending'])

    runQueue()

    const [vendorA, vendorB] = order.sub_orders
    expect(vendorNotificationsSince(offset)).toEqual([
      {
        order_id: order.id,
        sub_order_id: vendorA?.id,
        vendor_id: 1,
        vendor_name: 'Vendor A',
        // Lines, not units: USB-C cable and Notebook.
        item_count: 2,
        total: 11685,
      },
      {
        order_id: order.id,
        sub_order_id: vendorB?.id,
        vendor_id: 2,
        vendor_name: 'Vendor B',
        item_count: 1,
        total: 17100,
      },
    ])
    expect(rowCounts().jobs).toBe(0)
    expect(php<number>(`return DB::table('failed_jobs')->count();`)).toBe(0)
    expect(
      (await getOrder(request, order.id)).sub_orders.map((subOrder) => subOrder.status),
    ).toEqual(['notified', 'notified'])
  },
)

test(
  'notifies each of three vendors once',
  { tag: ['@A-BE5', '@A-BE6', '@D-08'] },
  async ({ request }) => {
    const offset = logOffset()
    const order = await placeOrder(request, THREE_VENDOR_CART)
    runQueue()

    const notifications = vendorNotificationsSince(offset)
    expect(notifications.map((notification) => notification.vendor_name)).toEqual([
      'Vendor A',
      'Vendor B',
      'Vendor C',
    ])
    expect(notifications.map((notification) => notification.sub_order_id)).toEqual(
      order.sub_orders.map((subOrder) => subOrder.id),
    )
    expect(notifications.map((notification) => notification.total)).toEqual(
      order.sub_orders.map((subOrder) => subOrder.total),
    )
  },
)

test(
  'logs nothing more when the worker runs again: a vendor is notified once',
  { tag: ['@D-08'] },
  async ({ request }) => {
    const order = await placeOrder(request, REFERENCE_CART)
    runQueue()
    const offset = logOffset()

    // The same job again, for a sub-order that is already notified: a retry or a duplicate delivery.
    const subOrderId = order.sub_orders[0]?.id
    php(
      `App\\Jobs\\NotifyVendorJob::dispatch(App\\Models\\SubOrder::findOrFail(${subOrderId})); return true;`,
    )
    expect(rowCounts().jobs).toBe(1)
    runQueue()

    expect(rowCounts().jobs).toBe(0)
    expect(vendorNotificationsSince(offset)).toEqual([])
    expect(php<number>(`return DB::table('failed_jobs')->count();`)).toBe(0)
  },
)

test(
  'queues nothing for an idempotent replay or a refused order',
  { tag: ['@D-08', '@D-38'] },
  async ({ request }) => {
    const key = crypto.randomUUID()
    await placeOrder(request, REFERENCE_CART, key)
    runQueue()
    const offset = logOffset()

    expect((await postOrder(request, REFERENCE_CART, key)).status()).toBe(201)
    expect(
      (
        await postOrder(request, {
          ...REFERENCE_CART,
          items: [{ product_id: PRODUCTS.clock.id, quantity: 1 }],
        })
      ).status(),
    ).toBe(422)
    expect(rowCounts().jobs).toBe(0)

    runQueue()
    expect(vendorNotificationsSince(offset)).toEqual([])
  },
)

test(
  'logs the vendor name the sub-order was placed with, even after the vendor is renamed',
  { tag: ['@D-08', '@D-29'] },
  async ({ request }) => {
    const offset = logOffset()
    await placeOrder(request, {
      customer_id: 2,
      items: [{ product_id: PRODUCTS.mug.id, quantity: 1 }],
    })
    php(`App\\Models\\Vendor::find(2)->update(['name' => 'Vendor B (renamed)']); return true;`)

    runQueue()

    expect(
      vendorNotificationsSince(offset).map((notification) => notification.vendor_name),
    ).toEqual(['Vendor B'])
  },
)

test('queues nothing when the database is seeded', { tag: ['@D-39'] }, async () => {
  expect(rowCounts().jobs).toBe(0)
})
