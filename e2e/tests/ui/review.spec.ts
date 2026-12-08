import { php, resetDatabase } from '../../support/backend'
import { SPA_URL } from '../../support/env'
import { expect, test } from '../../support/fixtures'
import { PRODUCTS, REFERENCE_CART, REFERENCE_ITEMS, REFERENCE_QUOTE } from '../../support/seed'
import {
  definition,
  expectBreakdown,
  gate,
  isQuoteRequest,
  nextQuote,
  seedCart,
} from '../../support/ui'

/**
 * ASSIGNMENT frontend 3 and 4: review the order before submitting it, grouped by vendor with each line's
 * vendor, price and discounts, every figure taken verbatim from the server's quote (D-09, D-33, D-44).
 */
test.beforeEach(() => resetDatabase())

test(
  'shows the reference cart grouped by vendor, with every figure exactly as the server quoted it',
  { tag: ['@A-FE3', '@A-FE4', '@A-BE4', '@D-09', '@D-33'] },
  async ({ page }) => {
    await seedCart(page, { ...REFERENCE_CART, checkout_key: null })
    const quoted = nextQuote(page)
    await page.goto('/review')

    const quote = await quoted
    expect(quote).toEqual(REFERENCE_QUOTE)
    await expect(page.getByRole('heading', { level: 1, name: 'Review your order' })).toBeFocused()
    await expect(
      page.getByText(
        'Ordering as Dana Loyal. Prices, discounts and totals are calculated by the server.',
      ),
    ).toBeVisible()
    await expectBreakdown(page, quote)

    // The same figures, spelled out, so a reader of this test sees what the screen says.
    const vendorA = page.getByRole('region', { name: 'Vendor A' })
    await expect(definition(vendorA.locator('dl'), 'Vendor total')).toHaveText('$116.85')
    await expect(
      definition(page.getByRole('region', { name: 'Vendor B' }).locator('dl'), 'Vendor total'),
    ).toHaveText('$171.00')
    await expect(definition(page.getByRole('group', { name: 'Order totals' }), 'Total')).toHaveText(
      '$287.85',
    )
    await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled()
  },
)

test(
  'shows "None" for a line without discounts, and no vendor or total discount rows when there are none',
  { tag: ['@A-FE3', '@D-48'] },
  async ({ page }) => {
    await seedCart(page, {
      customer_id: 2,
      items: [{ product_id: PRODUCTS.lamp.id, quantity: 2 }],
      checkout_key: null,
    })
    const quoted = nextQuote(page)
    await page.goto('/review')
    const quote = await quoted

    await expectBreakdown(page, quote)
    await expect(page.getByRole('cell', { name: 'None' })).toBeVisible()
    await expect(page.getByText('Vendor discounts')).toHaveCount(0)
    await expect(page.getByText('Total discounts')).toHaveCount(0)
  },
)

test(
  'asks the server for a fresh quote when it opens, and won’t place the order until it has one',
  { tag: ['@A-FE4', '@D-44', '@D-48'] },
  async ({ page, shop }) => {
    await seedCart(page, { ...REFERENCE_CART, checkout_key: null })
    await shop.open()
    await expect(definition(shop.cartTotals, 'Total')).toHaveText('$287.85')

    const { held, open: release } = gate()
    await page.route('**/api/cart/quote', async (route) => {
      await held
      await route.continue()
    })
    const fresh = page.waitForRequest((request) => request.url().endsWith('/api/cart/quote'))
    await shop.reviewLink.click()

    await fresh
    await expect(page).toHaveURL(`${SPA_URL}/review`)
    await expect(page.getByRole('status').filter({ hasText: 'Pricing your order…' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Place order' })).toHaveCount(0)
    release()
    await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled()
  },
)

test('says the cart is empty, with a way to the shop', { tag: ['@A-FE4'] }, async ({ page }) => {
  await page.goto('/review')

  await expect(page.getByText('Your cart is empty.')).toBeVisible()
  await page.getByRole('link', { name: 'Go to the shop' }).click()
  await expect(page).toHaveURL(`${SPA_URL}/`)
})

test('asks for a customer before pricing', { tag: ['@A-FE4', '@D-46'] }, async ({ page, shop }) => {
  await seedCart(page, { customer_id: null, items: REFERENCE_ITEMS, checkout_key: null })
  await page.goto('/review')

  await expect(
    page.getByText('Choose a customer above to see your prices and discounts.'),
  ).toBeVisible()
  await shop.chooseCustomer('Dana Loyal (loyal customer)')
  await expect(definition(shop.orderTotals, 'Total')).toHaveText('$287.85')
})

test(
  'renders whatever the server sends, unchanged: it never adds anything up itself',
  { tag: ['@D-09', '@D-48'] },
  async ({ page }) => {
    // A deliberately inconsistent quote, with a rule the real API doesn't have.
    const fake = structuredClone(REFERENCE_QUOTE)
    fake.subtotal = 111
    fake.discount_total = 22
    fake.total = 3333
    fake.discounts = [{ rule_key: 'winter', label: 'Winter sale −3%', scope: 'order', amount: 44 }]
    const vendorA = fake.sub_orders[0]
    if (vendorA === undefined) throw new Error('fixture')
    vendorA.total = 5
    const usb = vendorA.items[0]
    if (usb === undefined) throw new Error('fixture')
    usb.line_total = 7
    usb.discounts = [{ rule_key: 'winter', label: 'Winter sale −3%', scope: 'order', amount: 9 }]
    await page.route('**/api/cart/quote', (route) => route.fulfill({ json: { data: fake } }))
    await seedCart(page, { ...REFERENCE_CART, checkout_key: null })
    await page.goto('/review')

    await expectBreakdown(page, fake)
    await expect(definition(page.getByRole('group', { name: 'Order totals' }), 'Total')).toHaveText(
      '$33.33',
    )
    await expect(
      definition(page.getByRole('group', { name: 'Order totals' }), 'Winter sale −3%'),
    ).toHaveText('−$0.44')
  },
)

test.describe('when the quote fails', () => {
  test.use({ allowConsoleErrors: true })

  test('offers Try again for a server error', { tag: ['@A-FE4', '@D-47'] }, async ({ page }) => {
    await page.route('**/api/cart/quote', (route) =>
      route.fulfill({ status: 502, body: '<html>Bad gateway</html>' }),
    )
    await seedCart(page, { ...REFERENCE_CART, checkout_key: null })
    await page.goto('/review')

    const alert = page.getByRole('alert')
    await expect(alert).toContainText("Couldn't price your order.")
    await expect(alert).toContainText('The server had a problem. Please try again.')
    await expect(page.getByRole('button', { name: 'Place order' })).toHaveCount(0)

    await page.unroute('**/api/cart/quote')
    const retried = page.waitForResponse(isQuoteRequest)
    await alert.getByRole('button', { name: 'Try again' }).click()
    await retried
    await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled()
  })

  test(
    'explains a refused cart and links back to it, with no retry',
    { tag: ['@A-FE4', '@D-26', '@D-47'] },
    async ({ page, shop }) => {
      php(
        `App\\Models\\VendorOffer::where('product_id', ${PRODUCTS.notebook.id})->delete(); return true;`,
      )
      await seedCart(page, { ...REFERENCE_CART, checkout_key: null })
      await page.goto('/review')

      const alert = page.getByRole('alert')
      await expect(alert).toContainText("This cart can't be ordered yet.")
      await expect(alert).toContainText('The product has no available offer.')
      await expect(alert.getByRole('button')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Place order' })).toHaveCount(0)

      await page.getByRole('link', { name: 'Back to the cart' }).click()
      await expect(shop.cartLine('Notebook')).toContainText('The product has no available offer.')
    },
  )
})
