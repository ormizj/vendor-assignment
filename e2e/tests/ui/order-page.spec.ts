import { placeOrder } from '../../support/api'
import { resetDatabase, runQueue } from '../../support/backend'
import { API_URL, SPA_URL } from '../../support/env'
import { expect, test } from '../../support/fixtures'
import { REFERENCE_CART } from '../../support/seed'
import { expectBreakdown, gate } from '../../support/ui'

/**
 * ASSIGNMENT frontend 6: the created order and its vendor sub-orders, read from GET /api/orders/{id}, with
 * each sub-order's notification status (D-08, D-27, D-33, D-43, D-48).
 */
test.beforeEach(() => resetDatabase())

/** "Dec 8, 2026, 6:48 PM": en-US, medium date, short time, in the test browser's UTC (D-48). */
function placedAt(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  })
}

test(
  'shows the order, when and for whom it was placed, and each vendor sub-order pending notification',
  { tag: ['@A-FE6', '@D-33', '@D-48'] },
  async ({ page, playwright }) => {
    const api = await playwright.request.newContext({ baseURL: API_URL })
    const order = await placeOrder(api, REFERENCE_CART)
    await api.dispose()

    await page.goto(`/orders/${order.id}`)

    await expect(page.getByRole('heading', { level: 1, name: `Order #${order.id}` })).toBeFocused()
    const meta = page.getByText(/^Placed /)
    await expect(meta).toHaveText(
      `Placed ${placedAt(order.placed_at)} for Dana Loyal. Each vendor receives its own sub-order and is notified in the background.`,
    )
    await expect(meta.locator('time')).toHaveAttribute('datetime', order.placed_at)
    await expectBreakdown(page, order)
    await expect(page.getByText('Pending notification', { exact: true })).toHaveCount(2)
  },
)

test(
  'moves each sub-order to "Vendor notified" once the queue worker has run and the status is refreshed',
  { tag: ['@A-FE6', '@A-BE5', '@D-08', '@D-48'] },
  async ({ page, playwright }) => {
    const api = await playwright.request.newContext({ baseURL: API_URL })
    const order = await placeOrder(api, REFERENCE_CART)
    await api.dispose()
    const orderReads: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith(`/api/orders/${order.id}`)) orderReads.push(request.url())
    })
    await page.clock.install()
    await page.goto(`/orders/${order.id}`)
    await expect(page.getByText('Pending notification', { exact: true })).toHaveCount(2)

    runQueue()
    // No polling (D-48): two minutes of the page's timers pass, and it reads the order no more.
    await page.clock.runFor(120_000)
    await expect(page.getByText('Pending notification', { exact: true })).toHaveCount(2)
    expect(orderReads).toHaveLength(1)

    const { held, open: release } = gate()
    await page.route('**/api/orders/*', async (route) => {
      await held
      await route.continue()
    })
    await page.getByRole('button', { name: 'Refresh status' }).click()
    await expect(page.getByRole('button', { name: 'Refreshing…' })).toBeDisabled()
    release()

    for (const vendor of ['Vendor A', 'Vendor B']) {
      await expect(
        page.getByRole('region', { name: vendor }).getByText('Vendor notified', { exact: true }),
      ).toBeVisible()
    }
    await expect(page.getByText('Pending notification', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Refresh status' })).toBeEnabled()
  },
)

test(
  'opens from a link or a reload, with no state from the session',
  { tag: ['@A-FE6', '@D-43'] },
  async ({ page, playwright }) => {
    const api = await playwright.request.newContext({ baseURL: API_URL })
    const order = await placeOrder(api, REFERENCE_CART)
    await api.dispose()

    await page.goto(`/orders/${order.id}`)
    await expect(page.getByRole('heading', { level: 1, name: `Order #${order.id}` })).toBeVisible()
    await page.reload()
    await expectBreakdown(page, order)
  },
)

test(
  'shows a seeded order that has no discounts and was notified long ago',
  { tag: ['@A-FE6', '@D-39', '@D-48'] },
  async ({ page }) => {
    await page.goto('/orders/3')

    await expect(page.getByRole('heading', { level: 1, name: 'Order #3' })).toBeVisible()
    const vendorC = page.getByRole('region', { name: 'Vendor C' })
    await expect(vendorC.getByText('Vendor notified', { exact: true })).toBeVisible()
    await expect(vendorC.getByRole('row', { name: /^Desk lamp/ }).getByRole('cell')).toHaveText([
      '1',
      '$32.00',
      '$32.00',
      'None',
      '$32.00',
    ])
    await expect(page.getByText('Vendor discounts')).toHaveCount(0)
    await expect(page.getByText('Total discounts')).toHaveCount(0)
  },
)

test('links back to the shop', { tag: ['@A-FE6'] }, async ({ page }) => {
  await page.goto('/orders/1')
  await page.getByRole('link', { name: 'Continue shopping' }).click()
  await expect(page).toHaveURL(`${SPA_URL}/`)
})

test.describe('an order that can’t be shown', () => {
  test.use({ allowConsoleErrors: true })

  for (const id of ['abc', '1.5', '-1', '1234567890123456789']) {
    test(
      `says "Order not found." for /orders/${id} without asking the API`,
      { tag: ['@D-27'] },
      async ({ page }) => {
        const orderCalls: string[] = []
        page.on('request', (request) => {
          if (request.url().includes('/api/orders')) orderCalls.push(request.url())
        })
        await page.goto(`/orders/${id}`)

        await expect(page.getByRole('alert')).toHaveText('Order not found.')
        await expect(page.getByRole('heading', { level: 1, name: 'Your order' })).toBeVisible()
        expect(orderCalls).toEqual([])
      },
    )
  }

  test(
    'says "Order not found." for an unknown id, with no retry',
    { tag: ['@D-27'] },
    async ({ page }) => {
      await page.goto('/orders/999')

      const alert = page.getByRole('alert')
      await expect(alert).toHaveText('Order not found.')
      await expect(alert.getByRole('button')).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Continue shopping' })).toBeVisible()
    },
  )

  test('shows a server error with Try again', { tag: ['@D-47'] }, async ({ page }) => {
    await page.route('**/api/orders/1', (route) => route.fulfill({ status: 500, body: 'oops' }))
    await page.goto('/orders/1')

    const alert = page.getByRole('alert')
    await expect(alert).toHaveText(/The server had a problem\. Please try again\./)
    await page.unroute('**/api/orders/1')
    await alert.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Order #1' })).toBeVisible()
  })

  test('says so while the order loads', { tag: ['@D-48'] }, async ({ page }) => {
    const { held, open: release } = gate()
    await page.route('**/api/orders/1', async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/orders/1')

    await expect(page.getByRole('status').filter({ hasText: 'Loading your order…' })).toBeVisible()
    release()
    await expect(page.getByRole('heading', { level: 1, name: 'Order #1' })).toBeVisible()
  })
})
