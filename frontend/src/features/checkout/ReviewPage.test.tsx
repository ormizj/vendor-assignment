import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../../api/client'
import { customers, referenceCart, referenceQuote } from '../../test/fixtures'
import { renderApp, storeCart } from '../../test/renderApp'

beforeEach(() => {
  vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
})

function storeReferenceCart(customerId: number | null = 1) {
  storeCart({ ...referenceCart, customer_id: customerId, checkout_key: null })
}

function vendorSection(name: string) {
  return screen.getByRole('region', { name })
}

describe('the review page', () => {
  it('shows the reference cart grouped by vendor, with the totals the server sent', async () => {
    vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    storeReferenceCart()
    renderApp('/review')

    expect(await screen.findByText('Dana Loyal')).toBeInTheDocument()

    const vendorA = vendorSection('Vendor A')
    expect(within(vendorA).getByRole('row', { name: /USB-C cable/ })).toHaveTextContent('12')
    expect(within(vendorA).getByRole('row', { name: /Notebook/ })).toBeInTheDocument()
    expect(within(vendorA).getByText('Vendor total').nextSibling).toHaveTextContent('$116.85')

    const vendorB = vendorSection('Vendor B')
    const headphones = within(vendorB).getByRole('row', { name: /Headphones/ })
    expect(headphones).toHaveTextContent('$100.00')
    expect(headphones).toHaveTextContent('Electronics −10%')
    expect(headphones).toHaveTextContent('−$20.00')
    expect(within(vendorB).getByText('Vendor total').nextSibling).toHaveTextContent('$171.00')

    const orderTotals = document.querySelector('.order-breakdown > .totals') as HTMLElement
    expect(within(orderTotals).getByText('Electronics −10%').nextSibling).toHaveTextContent(
      '−$32.00',
    )
    expect(within(orderTotals).getByText('Loyal customer −5%').nextSibling).toHaveTextContent(
      '−$15.15',
    )
    expect(within(orderTotals).getByText('Total discounts').nextSibling).toHaveTextContent(
      '−$47.15',
    )
    expect(within(orderTotals).getByText('Total').nextSibling).toHaveTextContent('$287.85')
  })

  it('asks the server for a fresh quote when it opens', async () => {
    const quoteCart = vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
    storeReferenceCart()
    renderApp('/review')

    await screen.findByText('Dana Loyal')
    expect(quoteCart).toHaveBeenCalledWith(referenceCart, expect.any(AbortSignal))
  })

  it('says so when the cart is empty', async () => {
    renderApp('/review')

    expect(await screen.findByText(/Your cart is empty/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to the shop' })).toHaveAttribute('href', '/')
  })

  it('asks for a customer when none is chosen', async () => {
    storeReferenceCart(null)
    renderApp('/review')

    expect(
      await screen.findByText('Choose a customer above to see your prices and discounts.'),
    ).toBeInTheDocument()
  })

  it('explains a 422 and links back to the cart', async () => {
    vi.spyOn(api, 'quoteCart').mockRejectedValue(
      new ApiError(422, 'The product has no available offer.', {
        'items.1.product_id': ['The product has no available offer.'],
      }),
    )
    storeReferenceCart()
    renderApp('/review')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("This cart can't be ordered yet.")
    expect(alert).toHaveTextContent('The product has no available offer.')
    expect(screen.getByRole('link', { name: 'Back to the cart' })).toHaveAttribute('href', '/')
  })

  it('shows every vendor and line figure exactly as the server sent it', async () => {
    // Deliberately inconsistent: none of these add up, so a UI that summed lines or discounts would show
    // other numbers.
    const [vendorA, vendorB] = referenceQuote.sub_orders
    const [cable, notebook] = vendorA!.items
    const odd = {
      ...referenceQuote,
      sub_orders: [
        {
          ...vendorA!,
          subtotal: 1,
          discount_total: 2,
          total: 3,
          items: [
            {
              ...cable!,
              line_subtotal: 4,
              line_total: 5,
              discounts: [{ ...cable!.discounts[0]!, amount: 6 }],
            },
            notebook!,
          ],
        },
        vendorB!,
      ],
    }
    vi.spyOn(api, 'quoteCart').mockResolvedValue(odd)
    storeReferenceCart()
    renderApp('/review')

    const section = await screen.findByRole('region', { name: 'Vendor A' })
    expect(within(section).getByText('Vendor subtotal').nextSibling).toHaveTextContent('$0.01')
    expect(within(section).getByText('Vendor discounts').nextSibling).toHaveTextContent('−$0.02')
    expect(within(section).getByText('Vendor total').nextSibling).toHaveTextContent('$0.03')
    const cableRow = within(section).getByRole('row', { name: /USB-C cable/ })
    expect(cableRow).toHaveTextContent('$0.04')
    expect(cableRow).toHaveTextContent('−$0.06')
    expect(cableRow).toHaveTextContent('$0.05')
  })

  it('leaves out a vendor discounts row when the vendor has no discount', async () => {
    const [vendorA, vendorB] = referenceQuote.sub_orders
    vi.spyOn(api, 'quoteCart').mockResolvedValue({
      ...referenceQuote,
      sub_orders: [{ ...vendorA!, discount_total: 0 }, vendorB!],
    })
    storeReferenceCart()
    renderApp('/review')

    const section = await screen.findByRole('region', { name: 'Vendor A' })
    expect(within(section).queryByText('Vendor discounts')).not.toBeInTheDocument()
  })
})
