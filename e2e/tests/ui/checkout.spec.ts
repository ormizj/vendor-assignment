import type { Page, Request } from '@playwright/test'
import { php, resetDatabase, rowCounts } from '../../support/backend'
import { SPA_URL } from '../../support/env'
import { expect, test } from '../../support/fixtures'
import { FIRST_NEW_ORDER_ID, PRODUCTS, REFERENCE_CART } from '../../support/seed'
import { type ShopUi, isOrderRequest, seedCart, storedCart, gate } from '../../support/ui'

/**
 * ASSIGNMENT frontend 5: submit the order through the API. The button and the cart lock while it is
 * pending, every attempt for one cart sends one Idempotency-Key, and a failure that may have placed the
 * order offers a retry that can't place it twice (D-38, D-43, D-47, D-49).
 */
test.beforeEach(() => resetDatabase())

const UNCONFIRMED = "We couldn't confirm your order. Retrying is safe: it won't be placed twice."
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function orderRequests(page: Page): Request[] {
  const requests: Request[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/orders') && request.method() === 'POST') requests.push(request)
  })
  return requests
}

/** The reference cart for Dana, opened from the shop through its Review order link. */
async function openReview(page: Page, shop: ShopUi): Promise<void> {
  await seedCart(page, { ...REFERENCE_CART, checkout_key: null })
  await shop.open()
  await shop.reviewLink.click()
  await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled()
}

test(
  'places the order and opens it in place of the review, emptying the cart but keeping the customer',
  { tag: ['@A-FE5', '@A-FE6', '@D-38', '@D-43', '@D-46'] },
  async ({ page, shop }) => {
    const requests = orderRequests(page)
    await openReview(page, shop)

    const placed = page.waitForResponse(isOrderRequest)
    await page.getByRole('button', { name: 'Place order' }).click()
    const response = await placed

    expect(response.status()).toBe(201)
    expect(requests).toHaveLength(1)
    expect(requests[0]?.headers()['idempotency-key']).toMatch(UUID_V4)
    expect(requests[0]?.postDataJSON()).toEqual(REFERENCE_CART)
    await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
    await expect(
      page.getByRole('heading', { level: 1, name: `Order #${FIRST_NEW_ORDER_ID}` }),
    ).toBeFocused()
    expect(await storedCart(page)).toEqual({ customer_id: 1, items: [], checkout_key: null })
    await expect(shop.customer).toHaveValue('1')

    // The order replaced the review in history: Back goes to the shop, not to a review of an empty cart.
    await page.goBack()
    await expect(page).toHaveURL(`${SPA_URL}/`)
    await expect(
      shop.cart.getByText('Your cart is empty. Add a product to start an order.'),
    ).toBeVisible()
  },
)

test(
  'locks the button, the customer and the cart while the order is pending',
  { tag: ['@A-FE5', '@D-38', '@D-47'] },
  async ({ page, shop }) => {
    await openReview(page, shop)
    const { held, open } = gate()
    let sentKey: string | undefined
    await page.route('**/api/orders', async (route) => {
      sentKey = route.request().headers()['idempotency-key']
      await held
      await route.continue()
    })

    await page.getByRole('button', { name: 'Place order' }).click()

    const button = page.getByRole('button', { name: 'Placing order…' })
    await expect(button).toBeDisabled()
    await expect(page.locator('form')).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByRole('link', { name: 'Back to the cart' })).toHaveCount(0)
    await expect(page.getByText('Back to the cart')).toBeVisible()
    await expect(shop.customer).toBeDisabled()
    // The key is saved before the request goes, so a reload mid-request still knows it (D-45).
    expect(sentKey).toMatch(UUID_V4)
    expect((await storedCart(page))?.checkout_key).toBe(sentKey)

    // The shop, reached while the order is pending, can't change the cart.
    await page.getByRole('link', { name: 'Multi-vendor shop' }).click()
    await expect(
      shop.cart.getByRole('status').filter({ hasText: 'Placing your order…' }),
    ).toHaveText("Placing your order… The cart can't be changed until it's done.")
    for (const product of ['Headphones', 'USB-C cable', 'Coffee mug']) {
      await expect(shop.addButton(product)).toBeDisabled()
    }
    for (const product of ['Headphones', 'USB-C cable', 'Notebook']) {
      await expect(shop.quantity(product)).toBeDisabled()
      await expect(shop.increase(product)).toBeDisabled()
      await expect(shop.decrease(product)).toBeDisabled()
      await expect(shop.removeButton(product)).toBeDisabled()
    }

    open()
    await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
    await expect(shop.customer).toBeEnabled()
  },
)

test(
  'sends one order however fast the button is pressed',
  { tag: ['@A-FE5', '@D-38', '@D-47'] },
  async ({ page, shop }) => {
    const requests = orderRequests(page)
    await openReview(page, shop)

    // Three clicks in one task, before React can re-render and disable the button.
    await page
      .getByRole('button', { name: 'Place order' })
      .evaluate((button: HTMLButtonElement) => {
        button.click()
        button.click()
        button.click()
      })

    await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
    // The clicks ran in one task, so a second POST would already have started; this only lets it register.
    await page.waitForTimeout(500)
    expect(requests).toHaveLength(1)
    expect(rowCounts().orders).toBe(4)
  },
)

test.describe('when placing the order fails', () => {
  test.use({ allowConsoleErrors: true })

  test(
    'retries an order the server placed but whose answer was lost, and gets the same order back',
    { tag: ['@A-FE5', '@D-38', '@D-47'] },
    async ({ page, shop }) => {
      const requests = orderRequests(page)
      await openReview(page, shop)
      // The order reaches the real API and commits; the answer is replaced with a 500.
      await page.route('**/api/orders', async (route) => {
        await route.fetch()
        await route.fulfill({
          status: 500,
          contentType: 'text/html',
          body: '<h1>Gateway exploded</h1>',
        })
      })

      await page.getByRole('button', { name: 'Place order' }).click()

      const alert = page.getByRole('alert')
      await expect(alert).toContainText(UNCONFIRMED)
      await expect(alert).toContainText('The server had a problem. Please try again.')
      await expect(shop.customer).toBeEnabled()
      expect(rowCounts().orders).toBe(4)

      await page.unroute('**/api/orders')
      const retried = page.waitForResponse(isOrderRequest)
      await alert.getByRole('button', { name: 'Retry placing the order' }).click()
      const response = await retried

      expect(response.status()).toBe(201)
      expect(response.headers()['idempotent-replayed']).toBe('true')
      expect(requests).toHaveLength(2)
      expect(requests[1]?.headers()['idempotency-key']).toBe(
        requests[0]?.headers()['idempotency-key'],
      )
      await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
      expect(rowCounts().orders).toBe(4)
    },
  )

  test(
    'keeps an unconfirmed attempt in the cart, across a reload, with a way back to its retry',
    { tag: ['@A-FE5', '@D-38', '@D-45', '@D-47'] },
    async ({ page, shop }) => {
      const requests = orderRequests(page)
      await openReview(page, shop)
      await page.route('**/api/orders', (route) => route.abort('connectionreset'))

      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page.getByRole('alert')).toContainText(
        'Could not reach the server. Check your connection and try again.',
      )
      const key = (await storedCart(page))?.checkout_key
      expect(key).toMatch(UUID_V4)

      await page.getByRole('link', { name: 'Back to the cart' }).click()
      const notice = shop.cart.getByRole('alert')
      await expect(notice).toContainText(UNCONFIRMED)
      await expect(notice).toContainText('Could not reach the server.')
      await expect(notice).toContainText('Review and retry. Changing the cart starts a new order.')

      await page.unroute('**/api/orders')
      await page.reload()
      await expect(shop.cart.getByRole('alert')).toContainText(UNCONFIRMED)
      await shop.cart.getByRole('link', { name: 'Review and retry' }).click()
      await expect(page).toHaveURL(`${SPA_URL}/review`)
      await page.getByRole('button', { name: 'Place order' }).click()

      await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
      expect(requests.map((request) => request.headers()['idempotency-key'])).toEqual([key, key])
    },
  )

  test(
    'starts a new order, with a new key, once the cart changes',
    { tag: ['@D-38', '@D-45', '@D-47'] },
    async ({ page, shop }) => {
      const requests = orderRequests(page)
      await openReview(page, shop)
      await page.route('**/api/orders', (route) => route.abort('connectionreset'))
      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page.getByRole('alert')).toContainText(UNCONFIRMED)
      await page.unroute('**/api/orders')

      await page.getByRole('link', { name: 'Back to the cart' }).click()
      await shop.increase('Notebook').click()

      await expect(shop.cart.getByRole('alert')).toHaveCount(0)
      expect((await storedCart(page))?.checkout_key).toBeNull()
      await shop.reviewLink.click()
      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
      expect(requests[1]?.headers()['idempotency-key']).toMatch(UUID_V4)
      expect(requests[1]?.headers()['idempotency-key']).not.toBe(
        requests[0]?.headers()['idempotency-key'],
      )
    },
  )

  test(
    'drops the failure when the customer changes, and doesn’t bring it back for the first customer',
    { tag: ['@D-47'] },
    async ({ page, shop }) => {
      await openReview(page, shop)
      await page.route('**/api/orders', (route) => route.abort('connectionreset'))
      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page.getByRole('alert')).toContainText(UNCONFIRMED)

      await shop.chooseCustomer('Noah New')
      await expect(page.getByRole('alert')).toHaveCount(0)
      await shop.chooseCustomer('Dana Loyal (loyal customer)')
      await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled()
      await expect(page.getByRole('alert')).toHaveCount(0)
      expect((await storedCart(page))?.checkout_key).toBeNull()
    },
  )

  test(
    'explains a cart refused at submit beside its line, with no retry, and places nothing',
    { tag: ['@A-FE5', '@D-17', '@D-26', '@D-47'] },
    async ({ page, shop }) => {
      await openReview(page, shop)
      // The Notebook loses its last offer between the quote and the submit.
      php(
        `App\\Models\\VendorOffer::where('product_id', ${PRODUCTS.notebook.id})->delete(); return true;`,
      )

      await page.getByRole('button', { name: 'Place order' }).click()

      const alert = page.getByRole('alert')
      await expect(alert).toContainText("Your order wasn't placed.")
      await expect(alert).toContainText('The product has no available offer.')
      await expect(alert.getByRole('button')).toHaveCount(0)
      await expect(
        page
          .getByRole('region', { name: 'Vendor A' })
          .getByRole('rowheader', { name: /^Notebook/ }),
      ).toContainText('The product has no available offer.')
      expect(rowCounts().orders).toBe(3)

      // The cart shows the line's problem, not an unconfirmed order: the server refused it.
      await page.getByRole('link', { name: 'Back to the cart' }).click()
      await expect(shop.cartLine('Notebook')).toContainText('The product has no available offer.')
      await expect(shop.cart.getByText(UNCONFIRMED)).toHaveCount(0)
    },
  )

  test(
    'after a refused submit and a reload, shows the documented unconfirmed notice, whose retry is refused again',
    { tag: ['@D-47'] },
    async ({ page, shop }) => {
      await openReview(page, shop)
      php(
        `App\\Models\\VendorOffer::where('product_id', ${PRODUCTS.notebook.id})->delete(); return true;`,
      )
      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page.getByRole('alert')).toContainText("Your order wasn't placed.")

      // D-47's stated trade-off: the refusal isn't saved, so after a reload the kept key reads as unconfirmed.
      await page.goto('/')
      await expect(shop.cart.getByText(UNCONFIRMED)).toBeVisible()
      await shop.cart.getByRole('link', { name: 'Review and retry' }).click()
      await expect(page.getByRole('alert')).toContainText("This cart can't be ordered yet.")
      expect(rowCounts().orders).toBe(3)
    },
  )

  test(
    'reports a key that can’t be made like any other failure, and sends nothing',
    { tag: ['@D-47'] },
    async ({ page, shop }) => {
      // crypto.randomUUID exists only in a secure context; this is the page served over plain HTTP.
      await page.addInitScript(() => {
        Object.defineProperty(Crypto.prototype, 'randomUUID', {
          value: undefined,
          configurable: true,
        })
      })
      const requests = orderRequests(page)
      await openReview(page, shop)

      await page.getByRole('button', { name: 'Place order' }).click()

      const alert = page.getByRole('alert')
      await expect(alert).toContainText(UNCONFIRMED)
      await expect(alert).toContainText('Something went wrong. Please try again.')
      expect(requests).toHaveLength(0)
      await page.getByRole('link', { name: 'Back to the cart' }).click()
      await expect(shop.cart.getByRole('alert')).toHaveCount(0)
    },
  )

  test(
    'gives up after 30 seconds, then replays the order the server did place',
    { tag: ['@A-FE5', '@D-38', '@D-49'] },
    async ({ page, shop }) => {
      test.setTimeout(120_000)
      await openReview(page, shop)
      const { held, open } = gate()
      await page.route('**/api/orders', async (route) => {
        // The order commits on the server, but its answer never arrives in time.
        await route.fetch()
        await held
      })
      const started = Date.now()

      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page.getByRole('button', { name: 'Placing order…' })).toBeDisabled()

      const alert = page.getByRole('alert')
      await expect(alert).toContainText("The server didn't answer within 30 seconds.", {
        timeout: 40_000,
      })
      expect(Date.now() - started).toBeGreaterThanOrEqual(29_000)
      await expect(alert).toContainText(UNCONFIRMED)
      await expect(shop.customer).toBeEnabled()
      expect(rowCounts().orders).toBe(4)

      open()
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      const retried = page.waitForResponse(isOrderRequest)
      await alert.getByRole('button', { name: 'Retry placing the order' }).click()
      const response = await retried

      expect(response.headers()['idempotent-replayed']).toBe('true')
      await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
      expect(rowCounts().orders).toBe(4)
    },
  )
})
