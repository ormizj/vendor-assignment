import { resetDatabase } from '../../support/backend'
import { API_PORT, SPA_URL } from '../../support/env'
import { expect, test } from '../../support/fixtures'
import { gate } from '../../support/ui'
import { ORDERABLE, PRODUCTS, usd } from '../../support/seed'

/** ASSIGNMENT frontend 1: the products, each with its best vendor and price (D-32, D-43, D-48). */
test.beforeAll(() => resetDatabase())

test(
  'lists every product with its category, best vendor and unit price',
  { tag: ['@A-FE1', '@A-FE3', '@D-32'] },
  async ({ page, shop }) => {
    await shop.open()

    await expect(page).toHaveTitle('Multi-vendor shop')
    await expect(shop.products.getByRole('columnheader')).toHaveText([
      'Product',
      'Category',
      'Vendor',
      'Unit price',
      'Actions',
    ])
    await expect(shop.products.getByRole('rowheader')).toHaveText(
      Object.values(PRODUCTS).map((product) => product.name),
    )

    for (const product of ORDERABLE) {
      await expect(shop.productRow(product.name).getByRole('cell')).toHaveText([
        product.category.name,
        product.vendor.name,
        usd(product.price),
        'Add',
      ])
      await expect(shop.addButton(product.name)).toBeEnabled()
    }
  },
)

test(
  'lists a product nobody sells as unavailable, and it can’t be added',
  { tag: ['@A-FE1', '@D-26', '@D-32'] },
  async ({ page, shop }) => {
    await shop.open()

    await expect(shop.productRow('Wall clock').getByRole('cell')).toHaveText([
      'Home',
      'No vendor',
      'Not available',
      'Unavailable',
    ])
    await expect(page.getByRole('button', { name: 'Wall clock is unavailable' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Add Wall clock to cart' })).toHaveCount(0)
  },
)

test('focuses the page heading when the shop opens', { tag: ['@D-48'] }, async ({ page, shop }) => {
  await shop.open()
  await expect(page.getByRole('heading', { level: 1, name: 'Shop' })).toBeFocused()
})

test('says so while the products load', { tag: ['@A-FE1', '@D-48'] }, async ({ page }) => {
  const { held, open: release } = gate()
  await page.route('**/api/products', async (route) => {
    await held
    await route.continue()
  })

  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: 'Loading products…' })).toBeVisible()
  release()
  await expect(
    page.getByRole('table', { name: 'Products, each at its best vendor price' }),
  ).toBeVisible()
  await expect(page.getByText('Loading products…')).toHaveCount(0)
})

test.describe('when the products fail to load', () => {
  test.use({ allowConsoleErrors: true })

  test(
    'shows the server error and recovers with Try again',
    { tag: ['@A-FE1', '@D-47'] },
    async ({ page, shop }) => {
      await page.route('**/api/products', (route) =>
        route.fulfill({ status: 503, body: 'Service Unavailable' }),
      )
      await page.goto('/')

      const alert = page.getByRole('alert')
      await expect(alert).toContainText("Couldn't load the products.")
      await expect(alert).toContainText('The server had a problem. Please try again.')

      await page.unroute('**/api/products')
      await alert.getByRole('button', { name: 'Try again' }).click()
      await expect(shop.products).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
    },
  )

  for (const [what, reply, message] of [
    [
      'a 2xx without data',
      { status: 200, json: { products: [] } },
      'The server sent an unexpected response.',
    ],
    ['a 404 that isn’t JSON', { status: 404, body: '<html>Not here</html>' }, 'Not found.'],
    [
      'any other status that isn’t JSON',
      { status: 418, body: 'teapot' },
      'The request failed (HTTP 418).',
    ],
  ] as const) {
    test(`explains ${what}`, { tag: ['@D-47'] }, async ({ page }) => {
      await page.route('**/api/products', (route) => route.fulfill(reply))
      await page.goto('/')

      const alert = page.getByRole('alert')
      await expect(alert).toContainText("Couldn't load the products.")
      await expect(alert).toContainText(message)
      await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible()
    })
  }

  test('shows a lost connection', { tag: ['@A-FE1', '@D-47'] }, async ({ page }) => {
    await page.route('**/api/products', (route) => route.abort('internetdisconnected'))
    await page.goto('/')

    await expect(page.getByRole('alert')).toContainText(
      'Could not reach the server. Check your connection and try again.',
    )
  })
})

test('says when there are no products', { tag: ['@A-FE1'] }, async ({ page }) => {
  await page.route('**/api/products', (route) => route.fulfill({ json: { data: [] } }))
  await page.goto('/')

  await expect(page.getByText('There are no products yet.')).toBeVisible()
})

test(
  'calls the API only on its own origin, through the dev proxy',
  { tag: ['@D-30'] },
  async ({ page, shop }) => {
    const apiCalls: string[] = []
    page.on('request', (request) => {
      // fetch/XHR only: Vite also serves source modules such as /src/api/client.ts.
      if (['fetch', 'xhr'].includes(request.resourceType())) apiCalls.push(request.url())
    })
    await shop.open()
    await shop.chooseCustomer('Noah New')
    await shop.add('Coffee mug')
    await expect(shop.cartTotals).toBeVisible()

    expect(apiCalls.length).toBeGreaterThanOrEqual(3)
    for (const url of apiCalls) {
      expect(url.startsWith(`${SPA_URL}/api/`)).toBe(true)
      expect(url).not.toContain(String(API_PORT))
    }
  },
)

test.describe('navigation', () => {
  test(
    'shows Page not found for an unknown URL, with a way back',
    { tag: ['@D-43'] },
    async ({ page, shop }) => {
      await page.goto('/nowhere')

      await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
      await page.getByRole('link', { name: 'Back to the shop' }).click()
      await expect(page).toHaveURL(`${SPA_URL}/`)
      await expect(shop.products).toBeVisible()
    },
  )

  test('takes the header link home from any page', { tag: ['@D-43'] }, async ({ page, shop }) => {
    await page.goto('/review')
    await page.getByRole('link', { name: 'Multi-vendor shop' }).click()

    await expect(page).toHaveURL(`${SPA_URL}/`)
    await expect(shop.products).toBeVisible()
  })
})
