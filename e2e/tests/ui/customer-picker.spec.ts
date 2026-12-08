import { resetDatabase } from '../../support/backend'
import { expect, test } from '../../support/fixtures'
import { REFERENCE_ITEMS } from '../../support/seed'
import { definition, gate, seedCart, storedCart } from '../../support/ui'

/** The header's customer picker, which stands in for signing in (D-07, D-46). */
test.beforeAll(() => resetDatabase())

test(
  'starts with no customer chosen and marks the loyal customer',
  { tag: ['@D-07', '@D-46'] },
  async ({ shop }) => {
    await shop.open()

    await expect(shop.customer.getByRole('option')).toHaveText([
      'Choose a customer…',
      'Dana Loyal (loyal customer)',
      'Noah New',
    ])
    await expect(shop.customer).toHaveValue('')
    await expect(
      shop.cart.getByText('Your cart is empty. Add a product to start an order.'),
    ).toBeVisible()
  },
)

test(
  'remembers the chosen customer in the saved cart',
  { tag: ['@D-45', '@D-46'] },
  async ({ page, shop }) => {
    await shop.open()
    await shop.chooseCustomer('Noah New')

    expect(await storedCart(page)).toEqual({ customer_id: 2, items: [], checkout_key: null })
    await page.reload()
    await expect(shop.customer).toHaveValue('2')
  },
)

test(
  'reprices the cart when the customer changes: Noah $303.00, Dana $287.85',
  { tag: ['@A-FE3', '@D-07', '@D-46'] },
  async ({ page, shop }) => {
    await seedCart(page, { customer_id: 2, items: REFERENCE_ITEMS, checkout_key: null })
    await shop.open()
    await expect(definition(shop.cartTotals, 'Total')).toHaveText('$303.00')
    await expect(shop.cartTotals.getByText('Loyal customer −5%')).toHaveCount(0)

    await shop.chooseCustomer('Dana Loyal (loyal customer)')

    await expect(definition(shop.cartTotals, 'Total')).toHaveText('$287.85')
    await expect(definition(shop.cartTotals, 'Loyal customer −5%')).toHaveText('−$15.15')
  },
)

test('is disabled while the customers load', { tag: ['@D-46'] }, async ({ page, shop }) => {
  const { held, open: release } = gate()
  await page.route('**/api/customers', async (route) => {
    await held
    await route.continue()
  })

  await page.goto('/')
  await expect(shop.customer).toBeDisabled()
  await expect(shop.customer.getByRole('option').first()).toHaveText('Loading customers…')
  release()
  await expect(shop.customer).toBeEnabled()
  await expect(shop.customer.getByRole('option').first()).toHaveText('Choose a customer…')
})

test('says when there are no customers', { tag: ['@D-46'] }, async ({ page, shop }) => {
  await page.route('**/api/customers', (route) => route.fulfill({ json: { data: [] } }))
  await page.goto('/')

  await expect(shop.customer.getByRole('option')).toHaveText(['No customers yet'])
})

test.describe('when the customers fail to load', () => {
  test.use({ allowConsoleErrors: true })

  test(
    'shows the error in the header and recovers with Try again',
    { tag: ['@D-47'] },
    async ({ page, shop }) => {
      await page.route('**/api/customers', (route) =>
        route.fulfill({ status: 500, json: { message: 'Server Error' } }),
      )
      await page.goto('/')

      const alert = page.getByRole('banner').getByRole('alert')
      await expect(alert).toContainText("Couldn't load the customers.")
      await expect(alert).toContainText('Server Error')
      await expect(shop.customer).toHaveCount(0)

      await page.unroute('**/api/customers')
      await alert.getByRole('button', { name: 'Try again' }).click()
      await expect(shop.customer.getByRole('option')).toHaveCount(3)
    },
  )
})

test(
  'treats a saved customer the API no longer lists as no customer',
  { tag: ['@D-45', '@D-46'] },
  async ({ page, shop }) => {
    await seedCart(page, { customer_id: 99, items: REFERENCE_ITEMS, checkout_key: null })
    await shop.open()

    await expect(shop.customer).toHaveValue('')
    await expect(
      shop.cart.getByText('Choose a customer to see your prices and discounts.'),
    ).toBeVisible()
  },
)
