import type { CartLine } from '../../api/types'

/** A line holds 1 to 9999 units: the API's own limits (ASSESSMENTS.md D-21). */
export const MIN_QUANTITY = 1
export const MAX_QUANTITY = 9999
/** The most lines a cart may have (D-34). */
export const MAX_LINES = 500

/**
 * The cart is the body the API takes, plus the key for placing it. It lives in the client and is sent
 * whole with each quote and order (D-41).
 */
export interface CartState {
  /** Chosen in the picker; null until the customer chooses (D-46). */
  customer_id: number | null
  /** One line per product, in the order they were added (D-14). */
  items: CartLine[]
  /**
   * The Idempotency-Key for placing exactly this cart (D-38). Every retry of the same cart reuses it, and
   * any change to the lines or the customer clears it, because that is a different order.
   */
  checkout_key: string | null
}

export type CartAction =
  | { type: 'add'; productId: number }
  | { type: 'setQuantity'; productId: number; quantity: number }
  | { type: 'remove'; productId: number }
  | { type: 'clear' }
  | { type: 'setCustomer'; customerId: number | null }
  | { type: 'issueCheckoutKey'; key: string }

export const emptyCart: CartState = { customer_id: null, items: [], checkout_key: null }

export function isValidQuantity(quantity: number): boolean {
  return Number.isInteger(quantity) && quantity >= MIN_QUANTITY && quantity <= MAX_QUANTITY
}

function withItems(state: CartState, items: CartLine[]): CartState {
  return { ...state, items, checkout_key: null }
}

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      const line = state.items.find((item) => item.product_id === action.productId)

      if (line === undefined) {
        if (state.items.length >= MAX_LINES) return state
        return withItems(state, [...state.items, { product_id: action.productId, quantity: 1 }])
      }

      // The cart never holds a product twice: adding it again adds a unit to its line (D-14).
      return cartReducer(state, {
        type: 'setQuantity',
        productId: action.productId,
        quantity: Math.min(line.quantity + 1, MAX_QUANTITY),
      })
    }

    case 'setQuantity': {
      if (!isValidQuantity(action.quantity)) return state
      const line = state.items.find((item) => item.product_id === action.productId)
      if (line === undefined || line.quantity === action.quantity) return state

      return withItems(
        state,
        state.items.map((item) =>
          item.product_id === action.productId ? { ...item, quantity: action.quantity } : item,
        ),
      )
    }

    case 'remove': {
      if (!state.items.some((item) => item.product_id === action.productId)) return state
      return withItems(
        state,
        state.items.filter((item) => item.product_id !== action.productId),
      )
    }

    case 'clear':
      return withItems(state, [])

    case 'setCustomer':
      if (state.customer_id === action.customerId) return state
      return { ...state, customer_id: action.customerId, checkout_key: null }

    case 'issueCheckoutKey':
      // A key already issued for this cart is kept, so every retry sends the same one.
      if (state.checkout_key !== null) return state
      return { ...state, checkout_key: action.key }
  }
}
