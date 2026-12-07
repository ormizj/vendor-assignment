import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../../api/client'
import { customers, products } from '../../test/fixtures'
import { renderApp, storeCart, storedCart } from '../../test/renderApp'

beforeEach(() => {
  vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
})

function productRow(name: string) {
  return screen.getByRole('row', { name: new RegExp(`^${name}`) })
}

describe('the shop', () => {
  it("lists each product with its best offer's vendor and unit price", async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    renderApp()

    const headphones = await screen.findByRole('row', { name: /^Headphones/ })

    expect(within(headphones).getByText('Electronics')).toBeInTheDocument()
    expect(within(headphones).getByText('Vendor B')).toBeInTheDocument()
    expect(within(headphones).getByText('$100.00')).toBeInTheDocument()
  })

  it("can't add a product that nobody sells", async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    renderApp()

    const button = await screen.findByRole('button', { name: 'Wall clock is unavailable' })

    expect(button).toBeDisabled()
    expect(within(productRow('Wall clock')).getByText('Not available')).toBeInTheDocument()
  })

  it('shows a loading state, then an error with a retry that works', async () => {
    vi.spyOn(api, 'getProducts')
      .mockRejectedValueOnce(new ApiError(0, 'Could not reach the server.'))
      .mockResolvedValueOnce(products)
    const { user } = renderApp()

    expect(screen.getByText('Loading products…')).toBeInTheDocument()
    expect(await screen.findByText('Could not reach the server.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('row', { name: /^Headphones/ })).toBeInTheDocument()
  })

  it('says so when there are no products', async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue([])
    renderApp()

    expect(await screen.findByText('There are no products yet.')).toBeInTheDocument()
  })
})

describe('the cart', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
  })

  it('starts empty', async () => {
    renderApp()

    expect(await screen.findByText(/Your cart is empty/)).toBeInTheDocument()
  })

  it('adds a product, and adding it again raises its quantity instead of adding a line', async () => {
    const { user } = renderApp()

    await user.click(await screen.findByRole('button', { name: 'Add USB-C cable to cart' }))
    await user.click(screen.getByRole('button', { name: 'Add USB-C cable to cart' }))

    const cart = screen.getByRole('region', { name: 'Cart' })
    expect(within(cart).getAllByRole('listitem')).toHaveLength(1)
    expect(within(cart).getByRole('spinbutton', { name: 'Quantity of USB-C cable' })).toHaveValue(2)
    expect(storedCart()).toMatchObject({ items: [{ product_id: 3, quantity: 2 }] })
  })

  it('never lets a quantity go below 1, and removes a line only with Remove', async () => {
    const { user } = renderApp()
    await user.click(await screen.findByRole('button', { name: 'Add Notebook to cart' }))

    expect(screen.getByRole('button', { name: 'Decrease quantity of Notebook' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Remove Notebook from cart' }))

    expect(screen.getByText(/Your cart is empty/)).toBeInTheDocument()
  })

  it('takes a typed quantity, and puts the last valid one back when the typed one is invalid', async () => {
    const { user } = renderApp()
    await user.click(await screen.findByRole('button', { name: 'Add Notebook to cart' }))
    const input = screen.getByRole('spinbutton', { name: 'Quantity of Notebook' })

    await user.clear(input)
    await user.type(input, '12')
    expect(storedCart()).toMatchObject({ items: [{ product_id: 2, quantity: 12 }] })

    await user.clear(input)
    await user.type(input, '0')
    expect(screen.getByText('Enter a whole number from 1 to 9999.')).toBeInTheDocument()

    await user.tab()
    expect(input).toHaveValue(12)
  })

  it('keeps the cart after a reload', async () => {
    storeCart({ customer_id: null, items: [{ product_id: 1, quantity: 2 }], checkout_key: null })
    renderApp()

    expect(await screen.findByRole('spinbutton', { name: 'Quantity of Headphones' })).toHaveValue(2)
  })
})
