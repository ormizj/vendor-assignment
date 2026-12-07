import type { ReactNode } from 'react'
import { PlaceOrderContext, usePlaceOrderState } from './usePlaceOrder'

/** Holds the order being placed, so the header can lock the customer while it is pending (D-47). */
export function PlaceOrderProvider({ children }: { children: ReactNode }) {
  const placeOrder = usePlaceOrderState()

  return <PlaceOrderContext value={placeOrder}>{children}</PlaceOrderContext>
}
