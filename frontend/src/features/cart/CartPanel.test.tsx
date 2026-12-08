import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../../api/client'
import type { Quote } from '../../api/types'
import {
  bulkPensQuote,
  customers,
  products,
  referenceCart,
  referenceQuote,
} from '../../test/fixtures'
import { renderApp, storeCart, storedCart } from '../../test/renderApp'

beforeEach(() => {
  vi.spyOn(api, 'getProducts').mockResolvedValue(products)
  vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
})

function storeReferenceCart(customerId: number | null = 1) {
  storeCart({ ...referenceCart, customer_id: customerId, checkout_key: null })
}

/** The cart line holding the product's own Remove button. */
function cartLine(name: string) {
  const cart = screen.getByRole('region', { name: 'Cart' })
  const remove = within(cart).getByRole('button', { name: `Remove ${name} from cart` })
  return within(cart)
    .getAllByRole('listitem')
    .find((item) => item.contains(remove))!
}

describe('the priced cart', () => {
  it('asks for a customer before it asks the server for prices', async () => {
    const quoteCart = vi.spyOn(api, 'quoteCart')
    storeReferenceCart(null)
    renderApp()

    expect(
      await screen.findByText('Choose a customer to see your prices and discounts.'),
    ).toBeInTheDocument()
    expect(quoteCart).not.toHaveBeenCalled()
  })

  it('sends the whole cart, in cart order, for the chosen customer', async () => {
    const quoteCart = vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    storeReferenceCart()
    renderApp()

    await waitFor(() => expect(quoteCart).toHaveBeenCalled())
    expect(quoteCart.mock.calls[0]![0]).toEqual(referenceCart)
  })

  it("shows each line's vendor, unit price, discounts and total from the quote", async () => {
    vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    storeReferenceCart()
    renderApp()

    await screen.findByText('Total')
    const cable = cartLine('USB-C cable')

    expect(within(cable).getByText(/Vendor A/)).toHaveTextContent('Vendor A · $10.00 each')
    expect(within(cable).getByText('Electronics −10%').parentElement).toHaveTextContent('−$12.00')
    expect(within(cable).getByText('Loyal customer −5%').parentElement).toHaveTextContent('−$5.40')
    expect(within(cable).getByText(/Line total/)).toHaveTextContent('$102.60')

    const summary = screen.getByRole('group', { name: 'Cart totals' })
    expect(within(summary).getByText('Subtotal').nextSibling).toHaveTextContent('$335.00')
    expect(within(summary).getByText('Total').nextSibling).toHaveTextContent('$287.85')
    expect(screen.getByRole('link', { name: 'Review order' })).toHaveAttribute('href', '/review')
  })

  it('shows the figures exactly as the server sent them, without recomputing any', async () => {
    // Deliberately inconsistent: nothing here adds up, so a UI that recalculated would show other numbers.
    const odd: Quote = { ...referenceQuote, subtotal: 111, discount_total: 22, total: 12345 }
    vi.spyOn(api, 'quoteCart').mockResolvedValue(odd)
    storeReferenceCart()
    renderApp()

    const total = await screen.findByText('Total')
    expect(total.nextSibling).toHaveTextContent('$123.45')
    expect(screen.getByText('Subtotal').nextSibling).toHaveTextContent('$1.11')
  })

  it('says the cart is being priced until the first quote arrives', async () => {
    vi.spyOn(api, 'quoteCart').mockReturnValue(new Promise<Quote>(() => {}))
    storeReferenceCart()
    renderApp()

    expect(await screen.findByText('Pricing your cart…')).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('link', { name: 'Review order' })).not.toBeInTheDocument()
  })

  it('keeps the last figures on screen, marked as updating, while a new quote loads', async () => {
    vi.spyOn(api, 'quoteCart')
      .mockResolvedValueOnce(referenceQuote)
      .mockReturnValue(new Promise<Quote>(() => {}))
    storeReferenceCart()
    const { user } = renderApp()
    await screen.findByRole('group', { name: 'Cart totals' })

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Notebook' }))

    expect(await screen.findByText('Updating prices…')).toBeInTheDocument()
    const summary = screen.getByRole('group', { name: 'Cart totals' })
    expect(within(summary).getByText('Total').nextSibling).toHaveTextContent('$287.85')
  })

  it('prices the cart again after a quantity change', async () => {
    const quoteCart = vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    storeReferenceCart()
    const { user } = renderApp()
    await screen.findByText('Total')

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Notebook' }))

    await waitFor(() =>
      expect(quoteCart).toHaveBeenLastCalledWith(
        {
          customer_id: 1,
          items: [
            { product_id: 3, quantity: 12 },
            { product_id: 1, quantity: 2 },
            { product_id: 2, quantity: 4 },
          ],
        },
        expect.any(AbortSignal),
      ),
    )
  })

  it('shows a 422 next to the line it names', async () => {
    vi.spyOn(api, 'quoteCart').mockRejectedValue(
      new ApiError(422, 'The product has no available offer.', {
        'items.1.product_id': ['The product has no available offer.'],
      }),
    )
    storeReferenceCart()
    renderApp()

    await screen.findByText("This cart can't be ordered yet.")

    expect(
      within(cartLine('Headphones')).getByText('The product has no available offer.'),
    ).toBeInTheDocument()
    expect(
      within(cartLine('USB-C cable')).queryByText(/no available offer/),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Review order' })).not.toBeInTheDocument()
  })

  it('shows a 422 about the whole cart at the cart level', async () => {
    vi.spyOn(api, 'quoteCart').mockRejectedValue(
      new ApiError(422, 'The order subtotal must not exceed $999,999.99.', {
        items: ['The order subtotal must not exceed $999,999.99.'],
      }),
    )
    storeReferenceCart()
    renderApp()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The order subtotal must not exceed $999,999.99.')
  })

  it('offers a retry when the quote fails for another reason', async () => {
    vi.spyOn(api, 'quoteCart')
      .mockRejectedValueOnce(new ApiError(0, 'Could not reach the server.'))
      .mockResolvedValueOnce(referenceQuote)
    storeReferenceCart()
    const { user } = renderApp()

    await user.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Total')).toBeInTheDocument()
  })

  it("names each line from the quote when the products couldn't be loaded", async () => {
    vi.spyOn(api, 'getProducts').mockRejectedValue(
      new ApiError(500, 'The server had a problem. Please try again.'),
    )
    vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    storeReferenceCart()
    renderApp()

    await screen.findByText('Total')
    expect(cartLine('USB-C cable')).toHaveTextContent('Vendor A')
    expect(cartLine('Headphones')).toHaveTextContent('Vendor B')
    expect(cartLine('Notebook')).toHaveTextContent('Vendor A')
  })

  it('shows a discount from a rule it has never seen, by its label and amount', async () => {
    // A rule added to config/discounts.php reaches the SPA as one more entry in `discounts`. The
    // SPA shows its label and amount and never branches on `rule_key` (the Bonus, ASSESSMENTS.md
    // D-48).
    // These figures are made up for the test: the seeded API has no such rule.
    const winterSale = {
      rule_key: 'winter_sale',
      label: 'Winter sale −3%',
      scope: 'order',
      amount: 45,
    } as const
    const quote: Quote = {
      customer: { id: 2, name: 'Noah New' },
      currency: 'USD',
      subtotal: 1500,
      discount_total: 45,
      total: 1455,
      discounts: [winterSale],
      sub_orders: [
        {
          vendor: { id: 1, name: 'Vendor A' },
          subtotal: 1500,
          discount_total: 45,
          total: 1455,
          items: [
            {
              product: {
                id: 2,
                name: 'Notebook',
                category: { slug: 'stationery', name: 'Stationery' },
              },
              quantity: 3,
              unit_price: 500,
              line_subtotal: 1500,
              discount_total: 45,
              line_total: 1455,
              discounts: [winterSale],
            },
          ],
        },
      ],
    }
    vi.spyOn(api, 'quoteCart').mockResolvedValue(quote)
    storeCart({ customer_id: 2, items: [{ product_id: 2, quantity: 3 }], checkout_key: null })
    renderApp()

    const summary = await screen.findByRole('group', { name: 'Cart totals' })
    const notebook = cartLine('Notebook')
    expect(within(notebook).getByText('Winter sale −3%').parentElement).toHaveTextContent('−$0.45')
    expect(within(summary).getByText('Winter sale −3%').nextSibling).toHaveTextContent('−$0.45')
    expect(within(summary).getByText('Total').nextSibling).toHaveTextContent('$14.55')
  })

  it('shows the quantity discount when it wins a line', async () => {
    vi.spyOn(api, 'quoteCart').mockResolvedValue(bulkPensQuote)
    storeCart({ customer_id: 2, items: [{ product_id: 5, quantity: 10 }], checkout_key: null })
    renderApp()

    const summary = await screen.findByRole('group', { name: 'Cart totals' })
    const pens = cartLine('Ballpoint pens (10-pack)')
    expect(within(pens).getByText('10+ units −5%').parentElement).toHaveTextContent('−$2.00')
    expect(within(pens).getByText(/Line total/)).toHaveTextContent('$38.00')
    expect(within(summary).getByText('Total').nextSibling).toHaveTextContent('$38.00')
  })

  it('keeps an unconfirmed order in view after a reload, until the cart changes', async () => {
    vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    // The page was reloaded while the order was being placed: its key was saved (D-45), but its outcome
    // was never seen.
    storeCart({ ...referenceCart, checkout_key: '0b6f2c1e-9a4d-4c3b-8e7f-5d2a1b0c9e8f' })
    const { user } = renderApp()

    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent(
      "We couldn't confirm your order. Retrying is safe: it won't be placed twice.",
    )
    expect(within(notice).getByRole('link', { name: 'Review and retry' })).toHaveAttribute(
      'href',
      '/review',
    )

    // A changed cart is a new order under a new key (D-38), so the notice no longer applies. The line
    // takes its name from the catalogue, which may still be loading.
    await user.click(
      await screen.findByRole('button', { name: 'Increase quantity of USB-C cable' }),
    )

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(storedCart()).toMatchObject({ checkout_key: null })
  })
})
