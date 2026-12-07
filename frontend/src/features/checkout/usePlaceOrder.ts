import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { type ApiError, api, asApiError } from '../../api/client'
import type { CartInput } from '../../api/types'
import { useCart } from '../cart/useCart'
import { useCustomers } from './useCustomers'

export interface PlaceOrderState {
  isPending: boolean
  error: ApiError | undefined
  placeOrder: (input: CartInput) => void
}

/**
 * Frontend 5: places the order through POST /api/orders.
 *
 * Every attempt for the same cart sends the same Idempotency-Key, kept in the cart as `checkout_key`
 * (D-38, D-45): a retry after a timeout or a network error returns the order the first attempt placed,
 * never a second one. On success the cart is cleared, the customers are reloaded (their order counts and
 * loyalty change, D-46), and the order page opens in place of the review.
 */
export function usePlaceOrder(): PlaceOrderState {
  const { cart, dispatch } = useCart()
  const { reload: reloadCustomers } = useCustomers()
  const navigate = useNavigate()
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<ApiError | undefined>(undefined)
  const inFlight = useRef(false)

  async function placeOrder(input: CartInput) {
    // The button is disabled while pending; this also stops a second click landing before it re-renders.
    if (inFlight.current) return
    inFlight.current = true

    const key = cart.checkout_key ?? crypto.randomUUID()
    if (cart.checkout_key === null) dispatch({ type: 'issueCheckoutKey', key })

    setIsPending(true)
    setError(undefined)

    try {
      const order = await api.placeOrder(input, key)
      navigate(`/orders/${order.id}`, { replace: true })
      dispatch({ type: 'clear' })
      reloadCustomers()
    } catch (failure) {
      setError(asApiError(failure))
      setIsPending(false)
    } finally {
      inFlight.current = false
    }
  }

  return {
    isPending,
    error,
    placeOrder: (input) => void placeOrder(input),
  }
}
