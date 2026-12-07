import { type Dispatch, createContext, useContext } from 'react'
import type { CartAction, CartState } from './cartReducer'

export interface CartContextValue {
  cart: CartState
  dispatch: Dispatch<CartAction>
}

export const CartContext = createContext<CartContextValue | null>(null)

export function useCart(): CartContextValue {
  const value = useContext(CartContext)
  if (value === null) throw new Error('useCart must be used inside <CartProvider>.')
  return value
}
