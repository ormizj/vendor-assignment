import type { CartLine } from '../../api/types'
import { type CartState, MAX_LINES, emptyCart, isValidQuantity } from './cartReducer'

/** Versioned, so a future change to the stored shape can start from an empty cart (D-45). */
export const CART_STORAGE_KEY = 'vendor-assignment.cart.v1'

/** localStorage, or undefined where the browser refuses it (some private modes, sandboxed frames). */
function defaultStorage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function parseLine(value: unknown): CartLine | null {
  if (!isRecord(value) || !isId(value.product_id)) return null
  if (typeof value.quantity !== 'number' || !isValidQuantity(value.quantity)) return null
  return { product_id: value.product_id, quantity: value.quantity }
}

/**
 * Checks a stored cart, which may come from an older version of the app or have been edited by hand.
 * Anything that isn't a cart the API could accept is dropped as a whole.
 */
export function parseCart(value: unknown): CartState | null {
  if (!isRecord(value) || !Array.isArray(value.items) || value.items.length > MAX_LINES) return null

  const customerId = value.customer_id
  if (customerId !== null && !isId(customerId)) return null

  const key = value.checkout_key
  if (key !== null && (typeof key !== 'string' || key === '' || key.length > 255)) return null

  const items: CartLine[] = []
  for (const raw of value.items) {
    const line = parseLine(raw)
    if (line === null || items.some((item) => item.product_id === line.product_id)) return null
    items.push(line)
  }

  return { customer_id: customerId, items, checkout_key: key }
}

export function loadCart(storage: Storage | undefined = defaultStorage()): CartState {
  try {
    const stored = storage?.getItem(CART_STORAGE_KEY)
    if (stored == null) return emptyCart
    return parseCart(JSON.parse(stored)) ?? emptyCart
  } catch {
    return emptyCart
  }
}

export function saveCart(cart: CartState, storage: Storage | undefined = defaultStorage()): void {
  try {
    storage?.setItem(CART_STORAGE_KEY, JSON.stringify(cart))
  } catch {
    // Storage is full or blocked: the cart still works for this page, it just won't survive a reload.
  }
}
