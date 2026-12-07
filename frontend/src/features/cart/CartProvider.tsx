import { type ReactNode, useEffect, useMemo, useReducer } from 'react'
import { cartReducer } from './cartReducer'
import { loadCart, saveCart } from './cartStorage'
import { CartContext } from './useCart'

/** Holds the cart and saves it to localStorage on every change, so a reload keeps it (D-45). */
export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, dispatch] = useReducer(cartReducer, undefined, () => loadCart())

  useEffect(() => {
    saveCart(cart)
  }, [cart])

  const value = useMemo(() => ({ cart, dispatch }), [cart])

  return <CartContext value={value}>{children}</CartContext>
}
