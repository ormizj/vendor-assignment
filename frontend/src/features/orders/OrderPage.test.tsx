import { act, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NETWORK_ERROR_MESSAGE, api } from '../../api/client'
import type { Order, SubOrderStatus } from '../../api/types'
import { customers, referenceOrder } from '../../test/fixtures'
import { renderApp } from '../../test/renderApp'

/*
 * Frontend 6: the created order and its vendor sub-orders (60-react.md "After submitting": its id, totals,
 * and each vendor sub-order with its items and status), read from GET /api/orders/{id} (D-43).
 */

beforeEach(() => {
  vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
})

/** A promise the test settles by hand, to look at the page while the request is still in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

/** The reference order (sub-order 4 is Vendor A, 5 is Vendor B) with the given notification statuses. */
function referenceOrderWith(vendorA: SubOrderStatus, vendorB: SubOrderStatus): Order {
  const [subOrderA, subOrderB] = referenceOrder.sub_orders
  return {
    ...referenceOrder,
    sub_orders: [
      { ...subOrderA!, status: vendorA },
      { ...subOrderB!, status: vendorB },
    ],
  }
}

function vendorSection(name: string) {
  return screen.getByRole('region', { name })
}

describe('the order page', () => {
  it('shows the order id, when it was placed, and each vendor sub-order with its status, items and total', async () => {
    const getOrder = vi
      .spyOn(api, 'getOrder')
      .mockResolvedValue(referenceOrderWith('pending', 'notified'))
    renderApp('/orders/4')

    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    expect(getOrder).toHaveBeenCalledWith('4', expect.any(AbortSignal))
    expect(document.querySelector('time')).toHaveAttribute('datetime', '2026-12-07T22:15:56Z')
    expect(screen.getByText('Dana Loyal')).toBeInTheDocument()

    const vendorA = vendorSection('Vendor A')
    expect(within(vendorA).getByText('Pending notification')).toBeInTheDocument()
    expect(within(vendorA).queryByText('Vendor notified')).not.toBeInTheDocument()
    const cable = within(vendorA).getByRole('row', { name: /USB-C cable/ })
    expect(within(cable).getByRole('cell', { name: '12' })).toBeInTheDocument()
    const notebook = within(vendorA).getByRole('row', { name: /Notebook/ })
    expect(within(notebook).getByRole('cell', { name: '3' })).toBeInTheDocument()
    expect(within(vendorA).queryByRole('row', { name: /Headphones/ })).not.toBeInTheDocument()
    expect(within(vendorA).getByText('Vendor total').nextSibling).toHaveTextContent('$116.85')

    const vendorB = vendorSection('Vendor B')
    expect(within(vendorB).getByText('Vendor notified')).toBeInTheDocument()
    expect(within(vendorB).queryByText('Pending notification')).not.toBeInTheDocument()
    const headphones = within(vendorB).getByRole('row', { name: /Headphones/ })
    expect(within(headphones).getByRole('cell', { name: '2' })).toBeInTheDocument()
    expect(within(vendorB).queryByRole('row', { name: /USB-C cable/ })).not.toBeInTheDocument()
    expect(within(vendorB).queryByRole('row', { name: /Notebook/ })).not.toBeInTheDocument()
    expect(within(vendorB).getByText('Vendor total').nextSibling).toHaveTextContent('$171.00')

    expect(screen.getByText('Total').nextSibling).toHaveTextContent('$287.85')
    expect(screen.getByRole('link', { name: 'Continue shopping' })).toHaveAttribute('href', '/')
  })

  it('reads the order again on refresh and shows the updated status', async () => {
    const refreshed = deferred<Order>()
    const getOrder = vi
      .spyOn(api, 'getOrder')
      .mockResolvedValueOnce(referenceOrderWith('pending', 'pending'))
      .mockReturnValueOnce(refreshed.promise)
    const { user } = renderApp('/orders/4')
    await screen.findByRole('heading', { level: 1, name: 'Order #4' })
    expect(within(vendorSection('Vendor A')).getByText('Pending notification')).toBeInTheDocument()
    expect(within(vendorSection('Vendor B')).getByText('Pending notification')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Refresh status' }))

    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeInTheDocument()
    await waitFor(() => expect(getOrder).toHaveBeenCalledTimes(2))
    expect(getOrder).toHaveBeenLastCalledWith('4', expect.any(AbortSignal))

    await act(async () => refreshed.resolve(referenceOrderWith('notified', 'notified')))

    expect(
      await within(vendorSection('Vendor A')).findByText('Vendor notified'),
    ).toBeInTheDocument()
    expect(within(vendorSection('Vendor B')).getByText('Vendor notified')).toBeInTheDocument()
    expect(screen.queryByText('Pending notification')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh status' })).toBeInTheDocument()
  })

  it('says "Order not found." for an id the API answers with 404, with no retry', async () => {
    const getOrder = vi
      .spyOn(api, 'getOrder')
      .mockRejectedValue(new ApiError(404, 'Order not found.'))
    renderApp('/orders/999')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Order not found.')
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
    expect(getOrder).toHaveBeenCalledWith('999', expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: 'Continue shopping' })).toHaveAttribute('href', '/')
  })

  it.each(['abc', '4abc', '-4'])(
    'says "Order not found." for /orders/%s without asking the API',
    async (id) => {
      const getOrder = vi
        .spyOn(api, 'getOrder')
        .mockRejectedValue(new ApiError(404, 'Order not found.'))
      renderApp(`/orders/${id}`)

      expect(await screen.findByText('Order not found.')).toBeInTheDocument()
      expect(getOrder).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['no response arrives', new ApiError(0, NETWORK_ERROR_MESSAGE)],
    ['the server fails', new ApiError(500, 'The server had a problem. Please try again.')],
  ])('shows the error and a retry when %s', async (_, failure) => {
    const getOrder = vi
      .spyOn(api, 'getOrder')
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(referenceOrder)
    const { user } = renderApp('/orders/4')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(failure.message)

    await user.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Order #4' })).toBeInTheDocument()
    expect(getOrder).toHaveBeenCalledTimes(2)
  })
})
