import { type Locator, type Page, type Response, expect } from '@playwright/test'
import type { Order, Quote } from './api'
import { minus, usd } from './seed'

/**
 * Holds requests in a route handler until the test opens the gate, to see a loading, updating or pending
 * state: `const { held, open } = gate()`, then `await held` inside `page.route`.
 */
export function gate(): { held: Promise<void>; open: () => void } {
  let open = () => {}
  const held = new Promise<void>((resolve) => {
    open = resolve
  })
  return { held, open }
}

/** Where the SPA keeps the cart (D-45). */
export const CART_STORAGE_KEY = 'vendor-assignment.cart.v1'

export interface StoredCart {
  customer_id: number | null
  items: { product_id: number; quantity: number }[]
  checkout_key: string | null
}

/**
 * Puts a cart in localStorage before the app's first script runs. It is written once per tab, so a
 * reload in the test sees what the app saved, not this seed again.
 */
export async function seedCart(page: Page, cart: unknown): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('e2e-seeded') !== null) return
      localStorage.setItem(key, value)
      sessionStorage.setItem('e2e-seeded', '1')
    },
    [CART_STORAGE_KEY, typeof cart === 'string' ? cart : JSON.stringify(cart)] as const,
  )
}

export async function storedCart(page: Page): Promise<StoredCart | null> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), CART_STORAGE_KEY)
  return raw === null ? null : (JSON.parse(raw) as StoredCart)
}

export function isQuoteRequest(response: Response): boolean {
  return response.url().endsWith('/api/cart/quote') && response.request().method() === 'POST'
}

export function isOrderRequest(response: Response): boolean {
  return response.url().endsWith('/api/orders') && response.request().method() === 'POST'
}

/** The next successful quote the page receives, unwrapped. */
export async function nextQuote(page: Page): Promise<Quote> {
  const response = await page.waitForResponse((candidate) => isQuoteRequest(candidate))
  expect(response.status(), await response.text()).toBe(200)
  return ((await response.json()) as { data: Quote }).data
}

/** The value of one row of a <dl> of totals, found by its exact term. */
export function definition(list: Locator, term: string): Locator {
  return list.locator(`dt:text-is(${JSON.stringify(term)}) + dd`)
}

/**
 * The shop, cart, review and order screens, reached only through roles and labels, the way a person or a
 * screen reader finds them (50-testing.md).
 */
export class ShopUi {
  readonly products: Locator
  readonly cart: Locator
  readonly customer: Locator
  readonly cartTotals: Locator
  readonly orderTotals: Locator
  readonly reviewLink: Locator
  readonly placeOrderButton: Locator

  constructor(readonly page: Page) {
    this.products = page.getByRole('table', { name: 'Products, each at its best vendor price' })
    this.cart = page.getByRole('region', { name: 'Cart' })
    this.customer = page.getByLabel('Customer')
    this.cartTotals = page.getByRole('group', { name: 'Cart totals' })
    this.orderTotals = page.getByRole('group', { name: 'Order totals' })
    this.reviewLink = this.cart.getByRole('link', { name: 'Review order' })
    this.placeOrderButton = page.getByRole('button', { name: /^(Place order|Placing order…)$/ })
  }

  async open(): Promise<void> {
    await this.page.goto('/')
    await expect(this.products).toBeVisible()
  }

  productRow(name: string): Locator {
    return this.products
      .getByRole('row')
      .filter({ has: this.page.getByRole('rowheader', { name, exact: true }) })
  }

  addButton(name: string): Locator {
    return this.page.getByRole('button', { name: `Add ${name} to cart`, exact: true })
  }

  quantity(name: string): Locator {
    return this.page.getByRole('spinbutton', { name: `Quantity of ${name}`, exact: true })
  }

  increase(name: string): Locator {
    return this.page.getByRole('button', { name: `Increase quantity of ${name}`, exact: true })
  }

  decrease(name: string): Locator {
    return this.page.getByRole('button', { name: `Decrease quantity of ${name}`, exact: true })
  }

  removeButton(name: string): Locator {
    return this.page.getByRole('button', { name: `Remove ${name} from cart`, exact: true })
  }

  /** One line of the cart: its <li>, found by its own Remove button. */
  cartLine(name: string): Locator {
    return this.cart.getByRole('listitem').filter({ has: this.removeButton(name) })
  }

  cartLines(): Locator {
    return this.cart
      .getByRole('listitem')
      .filter({ has: this.page.getByRole('button', { name: /^Remove / }) })
  }

  async add(name: string): Promise<void> {
    await this.addButton(name).click()
  }

  async setQuantity(name: string, quantity: number): Promise<void> {
    await this.quantity(name).fill(String(quantity))
  }

  /** Adds each product and types its quantity, the way a shopper builds a cart. */
  async fillCart(lines: { name: string; quantity: number }[]): Promise<void> {
    for (const line of lines) {
      await this.add(line.name)
      if (line.quantity !== 1) await this.setQuantity(line.name, line.quantity)
    }
  }

  async chooseCustomer(label: string): Promise<void> {
    await this.customer.selectOption({ label })
  }

  vendorSection(vendorName: string): Locator {
    return this.page.getByRole('region', { name: vendorName, exact: true })
  }
}

/** A <dl> of totals shows exactly the server's figures: subtotal, each discount, total discounts, total. */
export async function expectTotals(list: Locator, quote: Quote): Promise<void> {
  const expected: [string, string][] = [
    ['Subtotal', usd(quote.subtotal)],
    ...quote.discounts.map((discount): [string, string] => [
      discount.label,
      minus(discount.amount),
    ]),
    ...(quote.discounts.length > 0
      ? [['Total discounts', minus(quote.discount_total)] as [string, string]]
      : []),
    ['Total', usd(quote.total)],
  ]
  await expect(list.locator('dt')).toHaveText(expected.map(([term]) => term))
  await expect(list.locator('dd')).toHaveText(expected.map(([, value]) => value))
}

/**
 * The review or order screen shows the quote or order exactly as the server sent it: one section per
 * vendor in the server's order, each line's quantity, unit price, subtotal, discounts and total, the vendor
 * totals, and the order totals. The test formats; it never adds anything up.
 */
export async function expectBreakdown(page: Page, quote: Quote | Order): Promise<void> {
  const shop = new ShopUi(page)
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(
    quote.sub_orders.map((subOrder) => subOrder.vendor.name),
  )

  for (const subOrder of quote.sub_orders) {
    const section = shop.vendorSection(subOrder.vendor.name)
    const table = section.getByRole('table', { name: `Items from ${subOrder.vendor.name}` })
    const rows = table.locator('tbody > tr')
    await expect(rows).toHaveCount(subOrder.items.length)

    for (const [index, item] of subOrder.items.entries()) {
      const row = rows.nth(index)
      await expect(row.getByRole('rowheader')).toHaveText(
        `${item.product.name}${item.product.category.name}`,
      )
      const cells = row.getByRole('cell')
      await expect(cells.nth(0)).toHaveText(String(item.quantity))
      await expect(cells.nth(1)).toHaveText(usd(item.unit_price))
      await expect(cells.nth(2)).toHaveText(usd(item.line_subtotal))
      if (item.discounts.length === 0) {
        await expect(cells.nth(3)).toHaveText('None')
      } else {
        await expect(cells.nth(3).getByRole('listitem')).toHaveText(
          item.discounts.map((discount) => `${discount.label} ${minus(discount.amount)}`),
        )
      }
      await expect(cells.nth(4)).toHaveText(usd(item.line_total))
    }

    const vendorTotals = section.locator('dl')
    await expect(definition(vendorTotals, 'Vendor subtotal')).toHaveText(usd(subOrder.subtotal))
    if (subOrder.discount_total === 0) {
      await expect(definition(vendorTotals, 'Vendor discounts')).toHaveCount(0)
    } else {
      await expect(definition(vendorTotals, 'Vendor discounts')).toHaveText(
        minus(subOrder.discount_total),
      )
    }
    await expect(definition(vendorTotals, 'Vendor total')).toHaveText(usd(subOrder.total))

    if ('status' in subOrder && subOrder.status !== undefined) {
      await expect(
        section.getByText(
          subOrder.status === 'pending' ? 'Pending notification' : 'Vendor notified',
          {
            exact: true,
          },
        ),
      ).toBeVisible()
    }
  }

  await expectTotals(shop.orderTotals, quote)
}
