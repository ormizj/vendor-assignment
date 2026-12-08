import type { Locator, Page } from '@playwright/test'
import { getOrder } from '../../support/api'
import { resetDatabase, runQueue } from '../../support/backend'
import { API_URL, SPA_URL } from '../../support/env'
import { expect, test } from '../../support/fixtures'
import { logOffset, vendorNotificationsSince } from '../../support/log'
import { FIRST_NEW_ORDER_ID, REFERENCE_QUOTE } from '../../support/seed'
import { definition, expectBreakdown, isOrderRequest, nextQuote } from '../../support/ui'

/**
 * The assignment, start to finish, the way a reviewer would try it: every numbered requirement in one run
 * through the real browser, API, queue and log. Start reading here.
 */
test.beforeEach(() => resetDatabase())

test(
  'a customer browses, builds a two-vendor cart, reviews it, places it, and each vendor is notified',
  {
    tag: [
      '@A-FE1',
      '@A-FE2',
      '@A-FE3',
      '@A-FE4',
      '@A-FE5',
      '@A-FE6',
      '@A-BE1',
      '@A-BE2',
      '@A-BE3',
      '@A-BE4',
      '@A-BE5',
      '@A-BE6',
      '@A-BONUS-DISCOUNTS',
    ],
  },
  async ({ page, shop, playwright }) => {
    const offset = logOffset()

    await test.step('frontend 1: the products, each at its best vendor and price', async () => {
      await shop.open()
      await expect(shop.productRow('USB-C cable')).toContainText('Vendor A')
      await expect(shop.productRow('USB-C cable')).toContainText('$10.00')
      await expect(shop.productRow('Headphones')).toContainText('Vendor B')
      await expect(shop.productRow('Headphones')).toContainText('$100.00')
    })

    await test.step('frontend 2: add products and manage quantities', async () => {
      await shop.chooseCustomer('Dana Loyal (loyal customer)')
      await shop.add('USB-C cable')
      await shop.setQuantity('USB-C cable', 12)
      await shop.add('Headphones')
      await shop.increase('Headphones').click()
      await shop.add('Notebook')
      await shop.setQuantity('Notebook', 3)
      await expect(shop.cartLines()).toHaveCount(3)
    })

    await test.step('frontend 3: the selected vendor and price, and the applicable discounts', async () => {
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$287.85')
      await expect(shop.cartLine('USB-C cable')).toContainText('Vendor A · $10.00 each')
      await expect(shop.cartLine('USB-C cable').getByRole('listitem').first()).toHaveText(
        'Electronics −10% −$12.00',
      )
      await expect(definition(shop.cartTotals, 'Loyal customer −5%')).toHaveText('−$15.15')
    })

    const quote = await test.step('frontend 4: review the order before submitting', async () => {
      const quoted = nextQuote(page)
      await shop.reviewLink.click()
      const result = await quoted
      expect(result).toEqual(REFERENCE_QUOTE)
      await expectBreakdown(page, result)
      return result
    })

    await test.step('frontend 5: submit the order through the API', async () => {
      const placed = page.waitForResponse(isOrderRequest)
      await page.getByRole('button', { name: 'Place order' }).click()
      expect((await placed).status()).toBe(201)
      await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
    })

    await test.step('frontend 6: the created order and its vendor sub-orders', async () => {
      await expect(
        page.getByRole('heading', { level: 1, name: `Order #${FIRST_NEW_ORDER_ID}` }),
      ).toBeVisible()
      const api = await playwright.request.newContext({ baseURL: API_URL })
      const order = await getOrder(api, FIRST_NEW_ORDER_ID)
      await api.dispose()
      expect(order.total).toBe(quote.total)
      await expectBreakdown(page, order)
      await expect(page.getByText('Pending notification', { exact: true })).toHaveCount(2)
    })

    await test.step('backend 5–6: one NotifyVendorJob per sub-order, logged to laravel.log', async () => {
      expect(vendorNotificationsSince(offset)).toEqual([])
      runQueue()
      expect(vendorNotificationsSince(offset)).toEqual([
        {
          order_id: 4,
          sub_order_id: 4,
          vendor_id: 1,
          vendor_name: 'Vendor A',
          item_count: 2,
          total: 11685,
        },
        {
          order_id: 4,
          sub_order_id: 5,
          vendor_id: 2,
          vendor_name: 'Vendor B',
          item_count: 1,
          total: 17100,
        },
      ])
      await page.getByRole('button', { name: 'Refresh status' }).click()
      await expect(page.getByText('Vendor notified', { exact: true })).toHaveCount(2)
    })
  },
)

test(
  'a new customer earns loyalty with their third order, and the fourth gets 5% off',
  { tag: ['@A-BONUS-LOYALTY', '@D-07', '@D-18', '@D-46'] },
  async ({ page, shop }) => {
    await shop.open()
    await shop.chooseCustomer('Noah New')

    for (let order = 1; order <= 3; order++) {
      await shop.add('Coffee mug')
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')
      await expect(shop.cartTotals.getByText('Loyal customer −5%')).toHaveCount(0)
      await shop.reviewLink.click()
      await page.getByRole('button', { name: 'Place order' }).click()
      await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID + order - 1}`)
      await page.getByRole('link', { name: 'Continue shopping' }).click()
    }

    // The picker reloads after each order, so it now marks Noah as loyal, and he is still chosen.
    await expect(
      shop.customer.getByRole('option', { name: 'Noah New (loyal customer)' }),
    ).toHaveCount(1)
    await expect(shop.customer).toHaveValue('2')
    await shop.add('Coffee mug')
    await expect(definition(shop.cartTotals, 'Loyal customer −5%')).toHaveText('−$0.60')
    await expect(definition(shop.cartTotals, 'Total')).toHaveText('$11.40')
  },
)

/** Presses Tab until `target` has focus: proof it can be reached without a mouse. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 80; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error('The element could not be reached with Tab')
}

test(
  'a keyboard-only customer can choose, add, adjust, review and place an order',
  { tag: ['@A-FE2', '@A-FE5', '@D-48'] },
  async ({ page, shop }) => {
    await shop.open()

    await tabTo(page, shop.customer)
    // Type-ahead picks an option on every platform; on macOS, ArrowDown opens the list instead.
    await page.keyboard.type('Dana')
    await expect(shop.customer).toHaveValue('1')

    await tabTo(page, shop.addButton('Headphones'))
    await page.keyboard.press('Enter')
    await tabTo(page, shop.addButton('Coffee mug'))
    await page.keyboard.press('Space')
    await tabTo(page, shop.increase('Coffee mug'))
    await page.keyboard.press('Enter')
    await expect(shop.quantity('Coffee mug')).toHaveValue('2')
    await tabTo(page, shop.quantity('Headphones'))
    await page.keyboard.press('ArrowUp')
    await expect(shop.quantity('Headphones')).toHaveValue('2')

    await expect(shop.reviewLink).toBeVisible()
    await tabTo(page, shop.reviewLink)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`${SPA_URL}/review`)
    const button = page.getByRole('button', { name: 'Place order' })
    await expect(button).toBeEnabled()
    await tabTo(page, button)
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(`${SPA_URL}/orders/${FIRST_NEW_ORDER_ID}`)
    // Headphones 2 × 10000 − 2000, Coffee mug 2 × 1200; loyalty 5% of 20400 = 1020.
    await expect(definition(shop.orderTotals, 'Total')).toHaveText('$193.80')
  },
)
