import { api } from '../../api/client'
import type { CartInput, Customer, Quote } from '../../api/types'
import { type RequestState, useRequest } from '../../lib/useRequest'
import type { CartState } from '../cart/cartReducer'

/** The quote request for a cart, or null while there is nothing to price. */
export function quoteInput(cart: CartState, customer: Customer | null): CartInput | null {
  if (customer === null || cart.items.length === 0) return null
  return { customer_id: customer.id, items: cart.items }
}

/**
 * Prices a cart with POST /api/cart/quote, the server's dry run of the order (D-09). Every price,
 * discount and total on the cart and review screens comes from here. The cart waits for a pause in
 * editing before it asks (D-44); the review asks at once.
 */
export function useQuote(input: CartInput | null, delayMs: number): RequestState<Quote> {
  return useRequest(
    input === null ? null : JSON.stringify(input),
    (signal) =>
      input === null
        ? Promise.reject(new Error('No cart to quote.'))
        : api.quoteCart(input, signal),
    { delayMs },
  )
}
