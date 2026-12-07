import { describe, expect, it } from 'vitest'
import { type CartState, MAX_LINES, cartReducer, emptyCart } from './cartReducer'

const withLines = (...items: Array<[number, number]>): CartState => ({
  customer_id: 1,
  items: items.map(([product_id, quantity]) => ({ product_id, quantity })),
  checkout_key: 'key-1',
})

describe('cartReducer', () => {
  it('adds a new product as a line of one unit', () => {
    const cart = cartReducer(emptyCart, { type: 'add', productId: 3 })

    expect(cart.items).toEqual([{ product_id: 3, quantity: 1 }])
  })

  it('adds a unit to the existing line when a product is added again', () => {
    const cart = cartReducer(withLines([3, 1], [1, 2]), { type: 'add', productId: 3 })

    expect(cart.items).toEqual([
      { product_id: 3, quantity: 2 },
      { product_id: 1, quantity: 2 },
    ])
  })

  it('sets a quantity', () => {
    const cart = cartReducer(withLines([3, 1]), { type: 'setQuantity', productId: 3, quantity: 12 })

    expect(cart.items).toEqual([{ product_id: 3, quantity: 12 }])
  })

  it.each([0, -1, 10000, 2.5, Number.NaN])('ignores a quantity of %s', (quantity) => {
    const before = withLines([3, 5])

    expect(cartReducer(before, { type: 'setQuantity', productId: 3, quantity })).toBe(before)
  })

  it('keeps a line at 9999 units when the product is added again', () => {
    const before = withLines([3, 9999])

    expect(cartReducer(before, { type: 'add', productId: 3 }).items).toEqual([
      { product_id: 3, quantity: 9999 },
    ])
  })

  it('removes a line only when asked to', () => {
    const cart = cartReducer(withLines([3, 1], [1, 2]), { type: 'remove', productId: 3 })

    expect(cart.items).toEqual([{ product_id: 1, quantity: 2 }])
  })

  it('clears the lines but keeps the customer', () => {
    const cart = cartReducer(withLines([3, 1]), { type: 'clear' })

    expect(cart).toEqual({ customer_id: 1, items: [], checkout_key: null })
  })

  it('refuses a line beyond the 500-line limit', () => {
    const full: CartState = {
      ...emptyCart,
      items: Array.from({ length: MAX_LINES }, (_, index) => ({
        product_id: index + 1,
        quantity: 1,
      })),
    }

    expect(cartReducer(full, { type: 'add', productId: MAX_LINES + 1 })).toBe(full)
  })

  it('chooses a customer', () => {
    expect(cartReducer(emptyCart, { type: 'setCustomer', customerId: 2 }).customer_id).toBe(2)
  })

  describe('the checkout key', () => {
    it('is issued once and then kept, so a retry sends the same key', () => {
      const issued = cartReducer(emptyCart, { type: 'issueCheckoutKey', key: 'first' })
      const again = cartReducer(issued, { type: 'issueCheckoutKey', key: 'second' })

      expect(again.checkout_key).toBe('first')
    })

    it.each([
      ['adding a product', { type: 'add', productId: 2 }],
      ['changing a quantity', { type: 'setQuantity', productId: 3, quantity: 4 }],
      ['removing a line', { type: 'remove', productId: 3 }],
      ['clearing the cart', { type: 'clear' }],
      ['choosing another customer', { type: 'setCustomer', customerId: 2 }],
    ] as const)('is dropped by %s, because that is a different order', (_, action) => {
      expect(cartReducer(withLines([3, 1]), action).checkout_key).toBeNull()
    })

    it('survives an action that changes nothing', () => {
      const before = withLines([3, 1])

      expect(cartReducer(before, { type: 'setCustomer', customerId: 1 })).toBe(before)
      expect(cartReducer(before, { type: 'setQuantity', productId: 3, quantity: 1 })).toBe(before)
    })
  })
})
