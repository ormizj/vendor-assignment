import { describe, expect, it } from 'vitest'
import { emptyCart } from './cartReducer'
import { CART_STORAGE_KEY, loadCart, parseCart, saveCart } from './cartStorage'

const cart = {
  customer_id: 1,
  items: [
    { product_id: 3, quantity: 12 },
    { product_id: 1, quantity: 2 },
  ],
  checkout_key: '3f1c9a7e-5b2d-4e8f-9c61-0a4b7d2e8f13',
}

describe('cartStorage', () => {
  it('round-trips a cart through localStorage', () => {
    saveCart(cart, localStorage)

    expect(loadCart(localStorage)).toEqual(cart)
  })

  it('starts empty when nothing is stored', () => {
    expect(loadCart(localStorage)).toEqual(emptyCart)
  })

  it('starts empty when the stored value is not JSON', () => {
    localStorage.setItem(CART_STORAGE_KEY, '{not json')

    expect(loadCart(localStorage)).toEqual(emptyCart)
  })

  it('starts empty when storage is unavailable', () => {
    expect(loadCart(undefined)).toEqual(emptyCart)
  })

  it.each([
    ['an array', []],
    ['items that are not a list', { ...cart, items: {} }],
    ['a quantity of 0', { ...cart, items: [{ product_id: 3, quantity: 0 }] }],
    ['a quantity over 9999', { ...cart, items: [{ product_id: 3, quantity: 10000 }] }],
    ['a quantity sent as a string', { ...cart, items: [{ product_id: 3, quantity: '2' }] }],
    ['a fractional product id', { ...cart, items: [{ product_id: 1.5, quantity: 1 }] }],
    [
      'a product twice',
      {
        ...cart,
        items: [
          { product_id: 3, quantity: 1 },
          { product_id: 3, quantity: 2 },
        ],
      },
    ],
    ['a customer id of 0', { ...cart, customer_id: 0 }],
    ['an empty checkout key', { ...cart, checkout_key: '' }],
    ['a checkout key over 255 characters', { ...cart, checkout_key: 'k'.repeat(256) }],
    [
      'more than 500 lines',
      {
        ...cart,
        items: Array.from({ length: 501 }, (_, index) => ({ product_id: index + 1, quantity: 1 })),
      },
    ],
  ])('rejects %s', (_, value) => {
    expect(parseCart(value)).toBeNull()
  })
})
