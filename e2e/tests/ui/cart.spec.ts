import type { Request } from '@playwright/test'
import { php, resetDatabase } from '../../support/backend'
import { expect, test } from '../../support/fixtures'
import { CAP_MESSAGE, PRODUCTS, REFERENCE_ITEMS, REFERENCE_QUOTE } from '../../support/seed'
import {
  CART_STORAGE_KEY,
  definition,
  expectTotals,
  gate,
  isQuoteRequest,
  nextQuote,
  seedCart,
  storedCart,
} from '../../support/ui'

/**
 * ASSIGNMENT frontend 2 and 3: build the cart, manage quantities, and see each line's vendor, price and
 * discounts, priced live by the server (D-41, D-44, D-45, D-47).
 */
test.beforeEach(() => resetDatabase())

const USB = PRODUCTS.usbC.name
const PENS = PRODUCTS.pens.name

function quoteRequests(page: import('@playwright/test').Page): Request[] {
  const requests: Request[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/cart/quote') && request.method() === 'POST')
      requests.push(request)
  })
  return requests
}

test.describe('building the cart', () => {
  test(
    'adds a product as a line with its best vendor and price, and Add again raises its quantity',
    { tag: ['@A-FE2', '@A-FE3', '@D-14', '@D-47'] },
    async ({ page, shop }) => {
      await shop.open()
      await expect(
        shop.cart.getByText('Your cart is empty. Add a product to start an order.'),
      ).toBeVisible()

      await shop.add(USB)
      await expect(shop.cartLines()).toHaveCount(1)
      await expect(shop.cartLine(USB)).toContainText('Vendor A · $10.00 each')
      await expect(shop.quantity(USB)).toHaveValue('1')

      await shop.add(USB)
      await expect(shop.cartLines()).toHaveCount(1)
      await expect(shop.quantity(USB)).toHaveValue('2')
      expect(await storedCart(page)).toEqual({
        customer_id: null,
        items: [{ product_id: PRODUCTS.usbC.id, quantity: 2 }],
        checkout_key: null,
      })
    },
  )

  test(
    'keeps lines in the order they were added',
    { tag: ['@A-FE2', '@D-44'] },
    async ({ shop }) => {
      await shop.open()
      await shop.add('Desk lamp')
      await shop.add('Headphones')
      await shop.add('Notebook')

      // Each line's quantity field is named after its product, so their order is the lines' order.
      const quantities = shop.cart.getByRole('spinbutton')
      await expect(quantities).toHaveCount(3)
      for (const [index, name] of ['Desk lamp', 'Headphones', 'Notebook'].entries()) {
        await expect(quantities.nth(index)).toHaveAccessibleName(`Quantity of ${name}`)
      }
    },
  )

  test(
    'steps a quantity between 1 and 9999 and never below 1',
    { tag: ['@A-FE2', '@D-21', '@D-47'] },
    async ({ shop }) => {
      await shop.open()
      await shop.add(USB)

      await expect(shop.decrease(USB)).toBeDisabled()
      await shop.increase(USB).click()
      await shop.increase(USB).click()
      await expect(shop.quantity(USB)).toHaveValue('3')
      await shop.decrease(USB).click()
      await expect(shop.quantity(USB)).toHaveValue('2')

      await shop.setQuantity(USB, 9999)
      await expect(shop.increase(USB)).toBeDisabled()
      await shop.add(USB)
      await expect(shop.quantity(USB)).toHaveValue('9999')
      await shop.decrease(USB).click()
      await expect(shop.quantity(USB)).toHaveValue('9998')
      await expect(shop.increase(USB)).toBeEnabled()
    },
  )

  for (const typed of ['0', '10000', '1.5', '-2', '']) {
    test(
      `refuses a typed quantity of "${typed}", says why, and restores the last valid one on leaving the field`,
      { tag: ['@A-FE2', '@D-21', '@D-47'] },
      async ({ page, shop }) => {
        await shop.open()
        await shop.add(USB)
        await shop.setQuantity(USB, 4)

        await shop.quantity(USB).fill(typed)
        await expect(shop.quantity(USB)).toHaveAttribute('aria-invalid', 'true')
        await expect(shop.cartLine(USB).getByRole('status')).toHaveText(
          'Enter a whole number from 1 to 9999.',
        )
        expect((await storedCart(page))?.items).toEqual([
          { product_id: PRODUCTS.usbC.id, quantity: 4 },
        ])

        await shop.quantity(USB).blur()
        await expect(shop.quantity(USB)).toHaveValue('4')
        await expect(shop.quantity(USB)).toHaveAttribute('aria-invalid', 'false')
        await expect(page.getByText('Enter a whole number from 1 to 9999.')).toHaveCount(0)
      },
    )
  }

  test(
    'removes a line only with its Remove button',
    { tag: ['@A-FE2', '@D-47'] },
    async ({ page, shop }) => {
      await shop.open()
      await shop.add(USB)
      await shop.add('Notebook')

      await shop.removeButton(USB).click()

      await expect(shop.cartLines()).toHaveCount(1)
      await expect(shop.cartLine('Notebook')).toBeVisible()
      await shop.removeButton('Notebook').click()
      await expect(
        shop.cart.getByText('Your cart is empty. Add a product to start an order.'),
      ).toBeVisible()
      expect((await storedCart(page))?.items).toEqual([])
    },
  )
})

test.describe('live prices', () => {
  test(
    'asks for no price until a customer is chosen',
    { tag: ['@D-44', '@D-46'] },
    async ({ page, shop }) => {
      const requests = quoteRequests(page)
      await shop.open()
      await shop.add(USB)
      // Nothing to wait for, so wait out the quote delay (QUOTE_DELAY_MS = 300) with room to spare.
      await page.waitForTimeout(800)

      expect(requests).toHaveLength(0)
      await expect(
        shop.cart.getByText('Choose a customer to see your prices and discounts.'),
      ).toBeVisible()
      await expect(shop.reviewLink).toHaveCount(0)
    },
  )

  test(
    'shows "Pricing your cart…" until the first quote, then the server’s totals and a Review order link',
    { tag: ['@A-FE3', '@D-44'] },
    async ({ page, shop }) => {
      const { held, open: release } = gate()
      await page.route('**/api/cart/quote', async (route) => {
        await held
        await route.continue()
      })
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add('Coffee mug')

      await expect(
        shop.cart.getByRole('status').filter({ hasText: 'Pricing your cart…' }),
      ).toBeVisible()
      await expect(shop.reviewLink).toHaveCount(0)
      release()
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')
      await expect(shop.reviewLink).toBeVisible()
    },
  )

  test(
    'keeps the last figures, marked "Updating prices…", while the next quote loads',
    { tag: ['@D-44'] },
    async ({ page, shop }) => {
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add('Coffee mug')
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')

      const { held, open: release } = gate()
      await page.route('**/api/cart/quote', async (route) => {
        await held
        await route.continue()
      })
      await shop.increase('Coffee mug').click()

      await expect(
        shop.cart.getByRole('status').filter({ hasText: 'Updating prices…' }),
      ).toBeVisible()
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')
      release()
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$24.00')
      await expect(page.getByText('Updating prices…')).toHaveCount(0)
    },
  )

  test(
    'waits for a pause in editing: five quick clicks send one quote, with the whole cart',
    { tag: ['@D-41', '@D-44'] },
    async ({ page, shop }) => {
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add('Notebook')
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$5.00')
      const requests = quoteRequests(page)
      const otherApiCalls: string[] = []
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (url.pathname.startsWith('/api/') && url.pathname !== '/api/cart/quote')
          otherApiCalls.push(url.pathname)
      })

      for (let click = 0; click < 5; click++) await shop.increase('Notebook').click()
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$30.00')
      // Longer than the 300 ms quote delay: a second, late quote would have been sent by now.
      await page.waitForTimeout(800)

      expect(requests).toHaveLength(1)
      expect(requests[0]?.postDataJSON()).toEqual({
        customer_id: 2,
        items: [{ product_id: 2, quantity: 6 }],
      })
      // The cart lives in the browser: editing it calls nothing but the quote (D-41).
      expect(otherApiCalls).toEqual([])
    },
  )

  test(
    'drops a quote that a newer edit has overtaken, so stale figures never show',
    { tag: ['@D-42', '@D-44'] },
    async ({ page, shop }) => {
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add('Coffee mug')
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')

      // Hold the quote for 2 mugs, then ask for 3 before it answers.
      const { held, open: release } = gate()
      let overtaken: Promise<void> | undefined
      await page.route('**/api/cart/quote', async (route) => {
        const quantity = (route.request().postDataJSON() as { items: { quantity: number }[] })
          .items[0]?.quantity
        if (quantity !== 2) return route.continue()
        overtaken = (async () => {
          await held
          // The real answer, $24.00, is passed on once the newer quote has been shown. The app should
          // have aborted this request, in which case passing it on fails: that is the expected outcome.
          try {
            await route.fulfill({ response: await route.fetch() })
          } catch {
            // Aborted by the page.
          }
        })()
        await overtaken
      })
      await shop.increase('Coffee mug').click()
      // "Updating prices…" shows during the quote delay too, so wait until the request is really out.
      await expect.poll(() => overtaken !== undefined).toBe(true)
      await expect(page.getByText('Updating prices…')).toBeVisible()
      await shop.increase('Coffee mug').click()
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$36.00')

      release()
      await overtaken
      // The late answer has now been handed to the page, or refused by it. Give React a moment to render
      // it, had it been accepted: the total must still be the newer one.
      await page.waitForTimeout(300)
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$36.00')
    },
  )

  test(
    'shows each line’s vendor, unit price, discounts and total, and the cart totals, exactly as quoted',
    { tag: ['@A-FE3', '@A-BONUS-DISCOUNTS', '@D-09', '@D-33', '@D-44'] },
    async ({ page, shop }) => {
      await shop.open()
      await shop.chooseCustomer('Dana Loyal (loyal customer)')
      await shop.fillCart([
        { name: USB, quantity: 12 },
        { name: 'Headphones', quantity: 2 },
      ])
      const final = nextQuote(page)
      await shop.add('Notebook')
      await shop.setQuantity('Notebook', 3)
      // The last quote is the one for the whole reference cart.
      let quote = await final
      while (quote.total !== REFERENCE_QUOTE.total) quote = await nextQuote(page)
      expect(quote).toEqual(REFERENCE_QUOTE)

      const usb = shop.cartLine(USB)
      await expect(usb).toContainText('Vendor A · $10.00 each')
      await expect(usb.getByRole('listitem')).toHaveText([
        'Electronics −10% −$12.00',
        'Loyal customer −5% −$5.40',
      ])
      await expect(usb).toContainText('Line total $102.60')

      const headphones = shop.cartLine('Headphones')
      await expect(headphones).toContainText('Vendor B · $100.00 each')
      await expect(headphones.getByRole('listitem')).toHaveText([
        'Electronics −10% −$20.00',
        'Loyal customer −5% −$9.00',
      ])
      await expect(headphones).toContainText('Line total $171.00')

      const notebook = shop.cartLine('Notebook')
      await expect(notebook).toContainText('Vendor A · $5.00 each')
      await expect(notebook.getByRole('listitem')).toHaveText(['Loyal customer −5% −$0.75'])
      await expect(notebook).toContainText('Line total $14.25')

      await expectTotals(shop.cartTotals, quote)
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$287.85')
    },
  )

  test(
    'shows the quantity discount appear at 10 packs of pens',
    { tag: ['@A-FE3', '@A-BONUS-DISCOUNTS', '@D-31', '@D-44'] },
    async ({ shop }) => {
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add(PENS)
      await shop.setQuantity(PENS, 9)
      await expect(shop.cartLine(PENS)).toContainText('Line total $36.00')
      await expect(shop.cartLine(PENS).getByRole('listitem')).toHaveCount(0)

      await shop.increase(PENS).click()

      await expect(shop.cartLine(PENS).getByRole('listitem')).toHaveText(['10+ units −5% −$2.00'])
      await expect(shop.cartLine(PENS)).toContainText('Line total $38.00')
      await expect(shop.cartLine(PENS)).toContainText('Vendor C · $4.00 each')
      await expect(definition(shop.cartTotals, '10+ units −5%')).toHaveText('−$2.00')
    },
  )

  test.describe('when the server refuses the cart', () => {
    // The browser logs every 4xx response as "Failed to load resource".
    test.use({ allowConsoleErrors: true })

    test(
      'shows the subtotal cap at the foot of the cart and hides Review order until it’s fixed',
      { tag: ['@D-28', '@D-47'] },
      async ({ page, shop }) => {
        await seedCart(page, {
          customer_id: 2,
          items: [
            { product_id: PRODUCTS.headphones.id, quantity: 9999 },
            { product_id: PRODUCTS.usbC.id, quantity: 10 },
          ],
          checkout_key: null,
        })
        await shop.open()

        const alert = shop.cart.getByRole('alert')
        await expect(alert).toContainText("This cart can't be ordered yet.")
        await expect(alert).toContainText(CAP_MESSAGE)
        await expect(shop.reviewLink).toHaveCount(0)

        await shop.decrease(USB).click()

        await expect(shop.cart.getByRole('alert')).toHaveCount(0)
        await expect(definition(shop.cartTotals, 'Subtotal')).toHaveText('$999,990.00')
        await expect(shop.reviewLink).toBeVisible()
      },
    )

    test(
      'shows a line’s error next to that line when its product can no longer be ordered',
      { tag: ['@D-26', '@D-47'] },
      async ({ page, shop }) => {
        await seedCart(page, { customer_id: 2, items: REFERENCE_ITEMS, checkout_key: null })
        php(
          `App\\Models\\VendorOffer::where('product_id', ${PRODUCTS.headphones.id})->delete(); return true;`,
        )
        await shop.open()

        await expect(shop.cartLine('Headphones')).toContainText(
          'The product has no available offer.',
        )
        await expect(shop.cartLine(USB)).not.toContainText('The product has no available offer.')
        await expect(shop.cart.getByRole('alert')).toContainText("This cart can't be ordered yet.")
        await expect(shop.cart.getByRole('alert')).toContainText('Fix the lines marked above.')
        await expect(shop.reviewLink).toHaveCount(0)

        await shop.removeButton('Headphones').click()
        await expect(shop.cart.getByRole('alert')).toHaveCount(0)
        await expect(shop.reviewLink).toBeVisible()
      },
    )
  })

  test.describe('when pricing fails', () => {
    test.use({ allowConsoleErrors: true })

    test('shows the error with Try again', { tag: ['@D-47'] }, async ({ page, shop }) => {
      await page.route('**/api/cart/quote', (route) =>
        route.fulfill({ status: 500, json: { message: 'Server Error' } }),
      )
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add('Coffee mug')

      const alert = shop.cart.getByRole('alert')
      await expect(alert).toContainText("Couldn't price your cart.")
      await expect(alert).toContainText('Server Error')
      await expect(shop.reviewLink).toHaveCount(0)

      await page.unroute('**/api/cart/quote')
      await alert.getByRole('button', { name: 'Try again' }).click()
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')
    })

    test(
      'still names each line from the quote when the catalogue fails to load',
      { tag: ['@D-47', '@D-48'] },
      async ({ page, shop }) => {
        await seedCart(page, {
          customer_id: 2,
          items: [{ product_id: 3, quantity: 1 }],
          checkout_key: null,
        })
        await page.route('**/api/products', (route) => route.fulfill({ status: 500, body: '' }))
        await page.goto('/')

        await expect(shop.cartLine(USB)).toContainText('Vendor A · $10.00 each')
        await expect(definition(shop.cartTotals, 'Total')).toHaveText('$9.00')
      },
    )
  })
})

test.describe('the saved cart', () => {
  test(
    'survives a reload with its lines and customer, and is priced again',
    { tag: ['@A-FE2', '@D-45'] },
    async ({ page, shop }) => {
      await shop.open()
      await shop.chooseCustomer('Dana Loyal (loyal customer)')
      await shop.fillCart([
        { name: USB, quantity: 12 },
        { name: 'Headphones', quantity: 2 },
        { name: 'Notebook', quantity: 3 },
      ])
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$287.85')

      expect(await storedCart(page)).toEqual({
        customer_id: 1,
        items: REFERENCE_ITEMS,
        checkout_key: null,
      })
      const requoted = page.waitForResponse(isQuoteRequest)
      await page.reload()

      await requoted
      await expect(shop.customer).toHaveValue('1')
      await expect(shop.quantity(USB)).toHaveValue('12')
      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$287.85')
    },
  )

  const tooMany = Array.from({ length: 501 }, (_, index) => ({
    product_id: index + 1,
    quantity: 1,
  }))
  const corrupt: [string, unknown][] = [
    ['text that isn’t JSON', '{not json'],
    ['a JSON array', []],
    ['a string', 'cart'],
    ['items that aren’t a list', { customer_id: 1, items: { a: 1 }, checkout_key: null }],
    [
      'the same product twice',
      {
        customer_id: 1,
        items: [
          { product_id: 3, quantity: 1 },
          { product_id: 3, quantity: 2 },
        ],
        checkout_key: null,
      },
    ],
    ['quantity 0', { customer_id: 1, items: [{ product_id: 3, quantity: 0 }], checkout_key: null }],
    [
      'quantity 10000',
      { customer_id: 1, items: [{ product_id: 3, quantity: 10000 }], checkout_key: null },
    ],
    [
      'a fractional quantity',
      { customer_id: 1, items: [{ product_id: 3, quantity: 1.5 }], checkout_key: null },
    ],
    [
      'a product id that isn’t positive',
      { customer_id: 1, items: [{ product_id: -3, quantity: 1 }], checkout_key: null },
    ],
    ['customer 0', { customer_id: 0, items: [{ product_id: 3, quantity: 1 }], checkout_key: null }],
    [
      'an empty checkout key',
      { customer_id: 1, items: [{ product_id: 3, quantity: 1 }], checkout_key: '' },
    ],
    [
      'a checkout key over 255 characters',
      { customer_id: 1, items: [{ product_id: 3, quantity: 1 }], checkout_key: 'k'.repeat(256) },
    ],
    ['501 lines', { customer_id: 1, items: tooMany, checkout_key: null }],
  ]

  for (const [what, value] of corrupt) {
    test(
      `starts empty from a stored cart with ${what}`,
      { tag: ['@D-45'] },
      async ({ page, shop }) => {
        await seedCart(page, value)
        await shop.open()

        await expect(
          shop.cart.getByText('Your cart is empty. Add a product to start an order.'),
        ).toBeVisible()
        await expect(shop.customer).toHaveValue('')
        await shop.add('Coffee mug')
        expect(await storedCart(page)).toEqual({
          customer_id: null,
          items: [{ product_id: PRODUCTS.mug.id, quantity: 1 }],
          checkout_key: null,
        })
      },
    )
  }

  test.describe('a cart of 500 lines', () => {
    // The 500 stored lines name products the API doesn't have, so their quote is a 422.
    test.use({ allowConsoleErrors: true })

    test('ignores a 501st product', { tag: ['@D-34', '@D-47'] }, async ({ page, shop }) => {
      const lines = Array.from({ length: 500 }, (_, index) => ({
        product_id: 1000 + index,
        quantity: 1,
      }))
      await seedCart(page, { customer_id: null, items: lines, checkout_key: null })
      await shop.open()
      await expect(shop.cartLines()).toHaveCount(500)

      await shop.add('Coffee mug')

      await expect(shop.cartLines()).toHaveCount(500)
      await expect(shop.cartLine('Coffee mug')).toHaveCount(0)
      expect((await storedCart(page))?.items).toHaveLength(500)
    })
  })

  test(
    'keeps working when localStorage refuses to save',
    { tag: ['@D-45'] },
    async ({ page, shop }) => {
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError')
        }
      })
      await shop.open()
      await shop.chooseCustomer('Noah New')
      await shop.add('Coffee mug')

      await expect(definition(shop.cartTotals, 'Total')).toHaveText('$12.00')
      expect(await page.evaluate((key) => localStorage.getItem(key), CART_STORAGE_KEY)).toBeNull()
    },
  )
})
