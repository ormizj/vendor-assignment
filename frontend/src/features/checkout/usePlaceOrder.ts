import { createContext, useContext, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { type ApiError, api, asApiError } from '../../api/client'
import type { CartInput } from '../../api/types'
import { useCart } from '../cart/useCart'
import { useCustomers } from './useCustomers'

export interface PlaceOrderState {
  isPending: boolean
  /** Why the last attempt failed, while the cart is still the one it was sent for (D-47). */
  error: ApiError | undefined
  placeOrder: (input: CartInput) => void
}

/** A failed attempt and the key it was sent with: null when no key could be made. */
interface Failure {
  key: string | null
  error: ApiError
}

/**
 * What the customer is told about an attempt that may have placed the order: it failed without a 422, or
 * the page was reloaded while it ran. The review and the cart both say it (D-47).
 */
export const UNCONFIRMED_ORDER_TITLE =
  "We couldn't confirm your order. Retrying is safe: it won't be placed twice."

export const PlaceOrderContext = createContext<PlaceOrderState | null>(null)

/**
 * The order being placed, shared by the review page (its button and messages), the header's customer
 * picker and the shop's cart, which are locked while an order is pending (D-47).
 */
export function usePlaceOrder(): PlaceOrderState {
  const value = useContext(PlaceOrderContext)
  if (value === null) throw new Error('usePlaceOrder must be used inside <PlaceOrderProvider>.')
  return value
}

/**
 * Frontend 5: places the order through POST /api/orders. Used once, by PlaceOrderProvider.
 *
 * Every attempt for the same cart sends the same Idempotency-Key, kept in the cart as `checkout_key`
 * (D-38, D-45): a retry after a timeout or a network error returns the order the first attempt placed,
 * never a second one. On success the cart is cleared, the customers are reloaded (their order counts and
 * loyalty change, D-46), and the order page opens in place of the review.
 */
export function usePlaceOrderState(): PlaceOrderState {
  const { cart, dispatch } = useCart()
  const { reload: reloadCustomers } = useCustomers()
  const navigate = useNavigate()
  const [isPending, setIsPending] = useState(false)
  const [failure, setFailure] = useState<Failure | undefined>(undefined)
  const inFlight = useRef(false)

  async function placeOrder(input: CartInput) {
    // The button is disabled while pending; this also stops a second click landing before it re-renders.
    if (inFlight.current) return
    inFlight.current = true
    setIsPending(true)
    setFailure(undefined)

    let key = cart.checkout_key

    try {
      // Made inside the try: crypto.randomUUID() exists only in a secure context (HTTPS or
      // localhost), and a throw must reach the catch and the finally like any other failure.
      if (key === null) {
        key = crypto.randomUUID()
        dispatch({ type: 'issueCheckoutKey', key })
      }

      const order = await api.placeOrder(input, key)
      navigate(`/orders/${order.id}`, { replace: true })
      dispatch({ type: 'clear' })
      reloadCustomers()
    } catch (caught) {
      setFailure({ key, error: asApiError(caught) })
    } finally {
      inFlight.current = false
      setIsPending(false)
    }
  }

  return {
    isPending,
    // A change to the lines or the customer clears the cart's key (the reducer), and the failure
    // goes with it: "Retrying is safe" no longer holds for a new order, and a 422 was about the old
    // cart.
    error: failure !== undefined && failure.key === cart.checkout_key ? failure.error : undefined,
    placeOrder: (input) => void placeOrder(input),
  }
}
