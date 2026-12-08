import type { ReactNode } from 'react'
import { PlaceOrderContext, usePlaceOrderState } from './usePlaceOrder'

/**
 * Holds the order being placed above the routes, so the header's customer picker and the shop's cart can
 * be locked while it is pending (D-47).
 */
export function PlaceOrderProvider({ children }: { children: ReactNode }) {
  const placeOrder = usePlaceOrderState()

  return <PlaceOrderContext value={placeOrder}>{children}</PlaceOrderContext>
}
