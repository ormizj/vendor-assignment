import { createContext, useContext } from 'react'
import type { Customer } from '../../api/types'
import type { RequestState } from '../../lib/useRequest'
import { useCart } from '../cart/useCart'

export const CustomersContext = createContext<RequestState<Customer[]> | null>(null)

/** The customers for the picker, loaded once and reloaded after an order (D-46). */
export function useCustomers(): RequestState<Customer[]> {
  const value = useContext(CustomersContext)
  if (value === null) throw new Error('useCustomers must be used inside <CustomersProvider>.')
  return value
}

/**
 * The customer the cart is for, or null when none is chosen. A stored id that is no longer in the list
 * counts as none, so a stale cart from localStorage never quotes for an unknown customer.
 */
export function useChosenCustomer(): Customer | null {
  const { cart } = useCart()
  const { data } = useCustomers()
  return data?.find((customer) => customer.id === cart.customer_id) ?? null
}
