import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { ApiError, NETWORK_ERROR_MESSAGE, api } from '../../api/client'
import type { Order } from '../../api/types'
import {
  customers,
  products,
  referenceCart,
  referenceOrder,
  referenceQuote,
} from '../../test/fixtures'
import { renderApp, storeCart, storedCart } from '../../test/renderApp'

/*
 * Frontend 5: submit the order (50-testing.md: the button is disabled while pending, an error is shown,
 * and a success screen shows the sub-orders), with the Idempotency-Key from 60-react.md and D-38/D-45.
 */

/** crypto.randomUUID() gives a version 4 UUID, the form Stripe suggests for an Idempotency-Key (D-38). */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

beforeEach(() => {
  vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
  vi.spyOn(api, 'quoteCart').mockResolvedValue(referenceQuote)
  vi.spyOn(api, 'getOrder').mockResolvedValue(referenceOrder)
})

/** A promise the test settles by hand, to look at the page while the request is still in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle
    reject = fail
  })
  return { promise, resolve, reject }
}

function storeReferenceCart() {
  storeCart({ ...referenceCart, checkout_key: null })
}

/** Opens /review and waits until the quote has arrived and "Place order" can be pressed. */
async function openReview() {
  const view = renderApp('/review')
  const button = await screen.findByRole('button', { name: 'Place order' })
  await waitFor(() => expect(button).toBeEnabled())
  return { ...view, button }
}

function vendorSection(name: string) {
  return screen.getByRole('region', { name })
}

/** The browser's Back button, labelled with the current path, so a test can walk the history. */
function BackButton() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      Back from {pathname}
    </button>
  )
}

describe('placing the order', () => {
  it('disables the button and says so while the order is being placed', async () => {
    const response = deferred<Order>()
    const placeOrder = vi.spyOn(api, 'placeOrder').mockReturnValue(response.promise)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    const placing = screen.getByRole('button', { name: 'Placing order…' })
    expect(placing).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Place order' })).not.toBeInTheDocument()

    // A second click while the first request is pending must not place a second order.
    await user.click(placing)
    expect(placeOrder).toHaveBeenCalledTimes(1)

    await act(async () => response.resolve(referenceOrder))
    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
  })

  it('sends the reviewed cart with a new UUID as its Idempotency-Key, saved before the response', async () => {
    const response = deferred<Order>()
    const placeOrder = vi.spyOn(api, 'placeOrder').mockReturnValue(response.promise)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    expect(placeOrder).toHaveBeenCalledWith(referenceCart, expect.stringMatching(UUID_V4))
    // The key is in localStorage while the request is in flight, so a reload can't lose it (D-45).
    expect(storedCart()).toMatchObject({ checkout_key: placeOrder.mock.calls[0]![1] })

    await act(async () => response.resolve(referenceOrder))
    await screen.findByRole('heading', { level: 1, name: 'Order #4' })
  })

  it('opens the placed order with both vendor sub-orders, empties the cart and reloads the customers', async () => {
    vi.spyOn(api, 'placeOrder').mockResolvedValue(referenceOrder)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    // The order page reads the order back by the id from the 201 (D-43).
    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    expect(api.getOrder).toHaveBeenCalledWith('4', expect.any(AbortSignal))

    const vendorA = vendorSection('Vendor A')
    expect(within(vendorA).getByText('Pending notification')).toBeInTheDocument()
    expect(within(vendorA).getByRole('row', { name: /USB-C cable/ })).toBeInTheDocument()
    expect(within(vendorA).getByRole('row', { name: /Notebook/ })).toBeInTheDocument()
    expect(within(vendorA).queryByRole('row', { name: /Headphones/ })).not.toBeInTheDocument()
    expect(within(vendorA).getByText('Vendor total').nextSibling).toHaveTextContent('$116.85')

    const vendorB = vendorSection('Vendor B')
    expect(within(vendorB).getByText('Pending notification')).toBeInTheDocument()
    expect(within(vendorB).getByRole('row', { name: /Headphones/ })).toBeInTheDocument()
    expect(within(vendorB).queryByRole('row', { name: /USB-C cable/ })).not.toBeInTheDocument()
    expect(within(vendorB).queryByRole('row', { name: /Notebook/ })).not.toBeInTheDocument()
    expect(within(vendorB).getByText('Vendor total').nextSibling).toHaveTextContent('$171.00')

    expect(screen.getByText('Total').nextSibling).toHaveTextContent('$287.85')

    // The cart is spent: its lines are gone, and its key with them (D-45).
    expect(storedCart()).toMatchObject({ items: [], checkout_key: null })
    // Dana's order count has changed, so the customer list is read again (D-46).
    await waitFor(() => expect(api.getCustomers).toHaveBeenCalledTimes(2))
  })

  it('replaces the review page in the history, so Back from the order goes to the shop', async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    vi.spyOn(api, 'placeOrder').mockResolvedValue(referenceOrder)
    storeReferenceCart()
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/', '/review']} initialIndex={1}>
        <App />
        <BackButton />
      </MemoryRouter>,
    )
    const button = await screen.findByRole('button', { name: 'Place order' })
    await waitFor(() => expect(button).toBeEnabled())

    await user.click(button)
    await screen.findByRole('heading', { level: 1, name: 'Order #4' })
    await user.click(screen.getByRole('button', { name: 'Back from /orders/4' }))

    // Post/redirect/get (D-43): Back skips the submitted review and lands on the shop.
    expect(screen.getByRole('button', { name: 'Back from /' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Shop' })).toBeInTheDocument()
  })

  it.each([
    ['no response arrives', new ApiError(0, NETWORK_ERROR_MESSAGE)],
    ['the server fails', new ApiError(500, 'The server had a problem. Please try again.')],
  ])('offers a safe retry that resends the same key when %s', async (_, failure) => {
    const placeOrder = vi
      .spyOn(api, 'placeOrder')
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(referenceOrder)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      "We couldn't confirm your order. Retrying is safe: it won't be placed twice.",
    )
    expect(alert).toHaveTextContent(failure.message)
    expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled()

    await user.click(within(alert).getByRole('button', { name: 'Retry placing the order' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    expect(placeOrder).toHaveBeenCalledTimes(2)
    const [first, retry] = placeOrder.mock.calls
    expect(first).toEqual([referenceCart, expect.stringMatching(UUID_V4)])
    expect(retry).toEqual(first)
  })

  it('sends the key already stored with the cart', async () => {
    const storedKey = '0b6f2c1e-9a4d-4c3b-8e7f-5d2a1b0c9e8f'
    const placeOrder = vi.spyOn(api, 'placeOrder').mockResolvedValue(referenceOrder)
    storeCart({ ...referenceCart, checkout_key: storedKey })
    const { user, button } = await openReview()

    await user.click(button)

    expect(placeOrder).toHaveBeenCalledWith(referenceCart, storedKey)
    await screen.findByRole('heading', { level: 1, name: 'Order #4' })
  })

  it('sends the same key again after a failed submit and a page reload', async () => {
    const placeOrder = vi
      .spyOn(api, 'placeOrder')
      .mockRejectedValueOnce(new ApiError(0, NETWORK_ERROR_MESSAGE))
      .mockResolvedValueOnce(referenceOrder)
    storeReferenceCart()
    const beforeReload = await openReview()
    await beforeReload.user.click(beforeReload.button)
    await screen.findByRole('alert')
    beforeReload.unmount()

    const afterReload = await openReview()
    await afterReload.user.click(afterReload.button)

    await screen.findByRole('heading', { level: 1, name: 'Order #4' })
    expect(placeOrder).toHaveBeenCalledTimes(2)
    expect(placeOrder.mock.calls[0]![1]).toMatch(UUID_V4)
    expect(placeOrder.mock.calls[1]![1]).toBe(placeOrder.mock.calls[0]![1])
  })

  it('makes a new key when the customer changes after a failed submit', async () => {
    const placeOrder = vi
      .spyOn(api, 'placeOrder')
      .mockRejectedValue(new ApiError(0, NETWORK_ERROR_MESSAGE))
    storeReferenceCart()
    const { user, button } = await openReview()
    await user.click(button)
    await screen.findByRole('alert')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Customer' }), 'Noah New')
    const again = screen.getByRole('button', { name: 'Place order' })
    await waitFor(() => expect(again).toBeEnabled())
    await user.click(again)

    await waitFor(() => expect(placeOrder).toHaveBeenCalledTimes(2))
    const [first, second] = placeOrder.mock.calls
    expect(second![0]).toEqual({ ...referenceCart, customer_id: 2 })
    expect(second![1]).toMatch(UUID_V4)
    expect(second![1]).not.toBe(first![1])
  })

  it.each([
    ['no response arrives', new ApiError(0, NETWORK_ERROR_MESSAGE), /Retrying is safe/],
    [
      'the cart is refused',
      new ApiError(422, 'The product has no available offer.', {
        'items.1.product_id': ['The product has no available offer.'],
      }),
      /The product has no available offer\./,
    ],
  ])(
    "drops the failed submit's message once the customer changes, when %s",
    async (_, failure, message) => {
      vi.spyOn(api, 'placeOrder').mockRejectedValue(failure)
      storeReferenceCart()
      const { user, button } = await openReview()
      await user.click(button)
      expect(await screen.findAllByText(message)).not.toHaveLength(0)

      // The new customer makes a new order with a new key (D-38): "Retrying is safe" would no
      // longer be true, and a 422 about the old cart no longer applies (D-47).
      await user.selectOptions(screen.getByRole('combobox', { name: 'Customer' }), 'Noah New')

      expect(screen.queryAllByText(message)).toHaveLength(0)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Place order' })).toBeInTheDocument()
    },
  )

  it("doesn't bring the message back when the first customer is chosen again", async () => {
    vi.spyOn(api, 'placeOrder').mockRejectedValue(new ApiError(0, NETWORK_ERROR_MESSAGE))
    storeReferenceCart()
    const { user, button } = await openReview()
    await user.click(button)
    await screen.findByText(/Retrying is safe/)
    const picker = screen.getByRole('combobox', { name: 'Customer' })

    // The same cart again, but under a new key: a retry would be a new order (D-47).
    await user.selectOptions(picker, 'Noah New')
    await user.selectOptions(picker, 'Dana Loyal (loyal customer)')

    expect(screen.queryByText(/Retrying is safe/)).not.toBeInTheDocument()
    expect(storedCart()).toMatchObject({ customer_id: 1, checkout_key: null })
  })

  it("locks the customer while the order is being placed, so a failure can't lose its cart", async () => {
    const pending = deferred<Order>()
    vi.spyOn(api, 'placeOrder').mockReturnValue(pending.promise)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    expect(screen.getByRole('combobox', { name: 'Customer' })).toBeDisabled()
    await act(async () => pending.resolve(referenceOrder))
    await screen.findByRole('heading', { level: 1, name: 'Order #4' })
    expect(screen.getByRole('combobox', { name: 'Customer' })).toBeEnabled()
  })

  it("reports a key it couldn't make, and lets the customer try again", async () => {
    // crypto.randomUUID() exists only in a secure context (HTTPS or localhost).
    vi.spyOn(crypto, 'randomUUID').mockImplementationOnce(() => {
      throw new TypeError('crypto.randomUUID is not a function')
    })
    const placeOrder = vi.spyOn(api, 'placeOrder').mockResolvedValue(referenceOrder)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    )
    expect(placeOrder).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Place order' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    expect(placeOrder).toHaveBeenCalledWith(referenceCart, expect.stringMatching(UUID_V4))
  })

  it("shows the API's messages for a 422, offers no retry, and keeps the cart", async () => {
    vi.spyOn(api, 'placeOrder').mockRejectedValue(
      new ApiError(422, 'The product has no available offer. (and 1 more error)', {
        'items.1.product_id': ['The product has no available offer.'],
        items: ['The order subtotal must not exceed $999,999.99.'],
      }),
    )
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Your order wasn't placed.")
    expect(alert).toHaveTextContent('The product has no available offer.')
    expect(alert).toHaveTextContent('The order subtotal must not exceed $999,999.99.')
    // The same cart would be refused again; it has to change first (D-47).
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()

    expect(screen.getByRole('heading', { level: 1, name: 'Review your order' })).toBeInTheDocument()
    expect(api.getOrder).not.toHaveBeenCalled()
    expect(storedCart()).toMatchObject({ customer_id: 1, items: referenceCart.items })
  })

  it('shows a 422 on a line next to that product, in its vendor group', async () => {
    vi.spyOn(api, 'placeOrder').mockRejectedValue(
      new ApiError(422, 'The product has no available offer.', {
        'items.1.product_id': ['The product has no available offer.'],
      }),
    )
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    await screen.findByText("Your order wasn't placed.")
    const headphones = within(vendorSection('Vendor B')).getByRole('row', { name: /Headphones/ })
    expect(headphones).toHaveTextContent('The product has no available offer.')
    expect(
      within(vendorSection('Vendor A')).queryByText('The product has no available offer.'),
    ).not.toBeInTheDocument()
  })

  it('keeps the customer on the page while the order is being placed', async () => {
    const pending = deferred<Order>()
    vi.spyOn(api, 'placeOrder').mockReturnValue(pending.promise)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)

    expect(screen.queryByRole('link', { name: 'Back to the cart' })).not.toBeInTheDocument()
    await act(async () => pending.resolve(referenceOrder))
    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
  })

  it("locks the cart while the order is being placed, so an edit can't drop its outcome", async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    const pending = deferred<Order>()
    vi.spyOn(api, 'placeOrder').mockReturnValue(pending.promise)
    storeReferenceCart()
    const { user, button } = await openReview()

    await user.click(button)
    // The header still leads to the shop while the request runs (D-47).
    await user.click(screen.getByRole('link', { name: 'Multi-vendor shop' }))

    // An edit would clear the key the request was sent with, and a failure would lose its safe retry.
    expect(await screen.findByRole('button', { name: 'Add Headphones to cart' })).toBeDisabled()
    expect(screen.getByText(/Placing your order…/)).toHaveAttribute('role', 'status')
    // Still pending, so nothing is unconfirmed yet.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Quantity of USB-C cable' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Decrease quantity of USB-C cable' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Increase quantity of USB-C cable' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove USB-C cable from cart' })).toBeDisabled()

    await act(async () => pending.resolve(referenceOrder))
    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    expect(storedCart()).toMatchObject({ items: [], checkout_key: null })
  })

  it("shows an attempt it couldn't confirm in the cart, with the way back to its safe retry", async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    const pending = deferred<Order>()
    const placeOrder = vi
      .spyOn(api, 'placeOrder')
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(referenceOrder)
    storeReferenceCart()
    const { user, button } = await openReview()
    await user.click(button)
    await user.click(screen.getByRole('link', { name: 'Multi-vendor shop' }))
    await screen.findByRole('heading', { level: 1, name: 'Shop' })

    // The failure arrives while the customer is on the shop, not on the review that sent it.
    await act(async () => pending.reject(new ApiError(0, NETWORK_ERROR_MESSAGE)))

    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent(
      "We couldn't confirm your order. Retrying is safe: it won't be placed twice.",
    )
    expect(notice).toHaveTextContent(NETWORK_ERROR_MESSAGE)
    expect(notice).toHaveTextContent('Changing the cart starts a new order.')
    expect(
      await screen.findByRole('button', { name: 'Remove USB-C cable from cart' }),
    ).toBeEnabled()

    await user.click(within(notice).getByRole('link', { name: 'Review and retry' }))
    await user.click(await screen.findByRole('button', { name: 'Retry placing the order' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    const [first, retry] = placeOrder.mock.calls
    expect(first).toEqual([referenceCart, expect.stringMatching(UUID_V4)])
    expect(retry).toEqual(first)
  })

  it.each([
    [
      'the cart was refused',
      () =>
        vi.spyOn(api, 'placeOrder').mockRejectedValue(
          new ApiError(422, 'The product has no available offer.', {
            'items.1.product_id': ['The product has no available offer.'],
          }),
        ),
      "Your order wasn't placed.",
    ],
    [
      'no key could be made, so nothing was sent',
      () =>
        vi.spyOn(crypto, 'randomUUID').mockImplementationOnce(() => {
          throw new TypeError('crypto.randomUUID is not a function')
        }),
      'Something went wrong. Please try again.',
    ],
  ])('shows no unconfirmed order in the cart when %s', async (_, arrange, message) => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    arrange()
    storeReferenceCart()
    const { user, button } = await openReview()
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)

    await user.click(screen.getByRole('link', { name: 'Back to the cart' }))

    // Neither attempt can have placed an order, so the cart has nothing to warn about (D-47).
    await screen.findByRole('button', { name: 'Remove USB-C cable from cart' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
