import type { Cart, Quote } from './api'

/**
 * The seeded catalogue (backend/database/seeders/DatabaseSeeder.php) and the figures each test cart must
 * produce. Every expected amount below is worked out by hand, in the comments, from the seeded prices and
 * config/discounts.php: 10+ units of one line −5%, Electronics −10%, the best line rule wins, then a loyal
 * customer −5% on the discounted subtotal, split pro-rata (largest remainder), rounded half up (D-05, D-06,
 * D-24). Nothing here is read back from the API under test.
 */

export const VENDOR_A = { id: 1, name: 'Vendor A' } as const
export const VENDOR_B = { id: 2, name: 'Vendor B' } as const
export const VENDOR_C = { id: 3, name: 'Vendor C' } as const

export const ELECTRONICS = { slug: 'electronics', name: 'Electronics' } as const
export const STATIONERY = { slug: 'stationery', name: 'Stationery' } as const
export const HOME = { slug: 'home', name: 'Home' } as const

/** The discount labels, with U+2212 MINUS SIGN, never a hyphen (D-40). */
export const LABEL = {
  quantity: '10+ units −5%',
  category: 'Electronics −10%',
  loyalty: 'Loyal customer −5%',
} as const

/** Each product with the offer that should win: the lowest price, then who set it first (D-03, D-35). */
export const PRODUCTS = {
  headphones: { id: 1, name: 'Headphones', category: ELECTRONICS, vendor: VENDOR_B, price: 10000 },
  // A tie at 500: A set it 25 days ago, C matched it 5 days ago. A wins.
  notebook: { id: 2, name: 'Notebook', category: STATIONERY, vendor: VENDOR_A, price: 500 },
  usbC: { id: 3, name: 'USB-C cable', category: ELECTRONICS, vendor: VENDOR_A, price: 1000 },
  mouse: { id: 4, name: 'Wireless mouse', category: ELECTRONICS, vendor: VENDOR_C, price: 2750 },
  // A tie at 400: C set it 12 days ago, A matched it 3 days ago. C wins despite A's lower id.
  pens: {
    id: 5,
    name: 'Ballpoint pens (10-pack)',
    category: STATIONERY,
    vendor: VENDOR_C,
    price: 400,
  },
  lamp: { id: 6, name: 'Desk lamp', category: HOME, vendor: VENDOR_C, price: 3200 },
  mug: { id: 7, name: 'Coffee mug', category: HOME, vendor: VENDOR_B, price: 1200 },
  // No offers at all.
  clock: { id: 8, name: 'Wall clock', category: HOME, vendor: null, price: null },
} as const

export const ORDERABLE = Object.values(PRODUCTS).filter((product) => product.vendor !== null)

export const DANA = { id: 1, name: 'Dana Loyal', orders_count: 3, is_loyal: true } as const
export const NOAH = { id: 2, name: 'Noah New', orders_count: 0, is_loyal: false } as const

/** The first order the suite places after a reseed: the seed has orders 1–3 (D-39). */
export const FIRST_NEW_ORDER_ID = 4

/**
 * The reference cart (.claude/rules/30-discount-engine.md), for Dana:
 *   USB-C cable  12 × 1000 = 12000, category −1200 (beats quantity −600) → 10800
 *   Headphones    2 × 10000 = 20000, category −2000                     → 18000
 *   Notebook      3 × 500   =  1500, no line rule                       →  1500
 *   discounted subtotal 30300; loyalty 5% = 1515, split 540 / 900 / 75 (exact shares)
 *   lines: 10260, 17100, 1425. Vendor A (USB-C, Notebook): 13500 − 1815 = 11685. Vendor B: 20000 − 2900 = 17100.
 *   order: 33500 − 4715 = 28785.
 */
export const REFERENCE_ITEMS = [
  { product_id: PRODUCTS.usbC.id, quantity: 12 },
  { product_id: PRODUCTS.headphones.id, quantity: 2 },
  { product_id: PRODUCTS.notebook.id, quantity: 3 },
]
export const REFERENCE_CART: Cart = { customer_id: DANA.id, items: REFERENCE_ITEMS }

export const REFERENCE_QUOTE: Quote = {
  customer: { id: DANA.id, name: DANA.name },
  currency: 'USD',
  subtotal: 33500,
  discount_total: 4715,
  total: 28785,
  discounts: [
    { rule_key: 'category', label: LABEL.category, scope: 'line', amount: 3200 },
    { rule_key: 'loyalty', label: LABEL.loyalty, scope: 'order', amount: 1515 },
  ],
  sub_orders: [
    {
      vendor: VENDOR_A,
      subtotal: 13500,
      discount_total: 1815,
      total: 11685,
      items: [
        {
          product: { id: 3, name: 'USB-C cable', category: ELECTRONICS },
          quantity: 12,
          unit_price: 1000,
          line_subtotal: 12000,
          discount_total: 1740,
          line_total: 10260,
          discounts: [
            { rule_key: 'category', label: LABEL.category, scope: 'line', amount: 1200 },
            { rule_key: 'loyalty', label: LABEL.loyalty, scope: 'order', amount: 540 },
          ],
        },
        {
          product: { id: 2, name: 'Notebook', category: STATIONERY },
          quantity: 3,
          unit_price: 500,
          line_subtotal: 1500,
          discount_total: 75,
          line_total: 1425,
          discounts: [{ rule_key: 'loyalty', label: LABEL.loyalty, scope: 'order', amount: 75 }],
        },
      ],
    },
    {
      vendor: VENDOR_B,
      subtotal: 20000,
      discount_total: 2900,
      total: 17100,
      items: [
        {
          product: { id: 1, name: 'Headphones', category: ELECTRONICS },
          quantity: 2,
          unit_price: 10000,
          line_subtotal: 20000,
          discount_total: 2900,
          line_total: 17100,
          discounts: [
            { rule_key: 'category', label: LABEL.category, scope: 'line', amount: 2000 },
            { rule_key: 'loyalty', label: LABEL.loyalty, scope: 'order', amount: 900 },
          ],
        },
      ],
    },
  ],
}

/** The same cart for Noah, who is not loyal: no stage 2. 33500 − 3200 = 30300; A 12300, B 18000. */
export const REFERENCE_CART_NOAH: Cart = { customer_id: NOAH.id, items: REFERENCE_ITEMS }

/**
 * All three rules in one order, for Dana (PlaceOrderTest's three-rule cart):
 *   Notebook   10 × 500   =  5000, quantity −250 → 4750 (Vendor A)
 *   Headphones  1 × 10000 = 10000, category −1000 → 9000 (Vendor B)
 *   base 13750; loyalty 5% = 687.5 → 688 (half up)
 *   shares: 688 × 4750/13750 = 237.67, 688 × 9000/13750 = 450.33 → floors 237 + 450 = 687;
 *   the leftover cent goes to the larger remainder, the Notebook: 238 / 450.
 *   Notebook 5000 − 488 = 4512; Headphones 10000 − 1450 = 8550; order 15000 − 1938 = 13062.
 *   Summary in order of first appearance (Vendor A first): quantity 250, loyalty 688, category 1000.
 */
export const THREE_RULE_CART: Cart = {
  customer_id: DANA.id,
  items: [
    { product_id: PRODUCTS.notebook.id, quantity: 10 },
    { product_id: PRODUCTS.headphones.id, quantity: 1 },
  ],
}

/** Three vendors: USB-C (A), Headphones (B), Desk lamp (C). Noah, so no loyalty. */
export const THREE_VENDOR_CART: Cart = {
  customer_id: NOAH.id,
  items: [
    { product_id: PRODUCTS.lamp.id, quantity: 1 },
    { product_id: PRODUCTS.usbC.id, quantity: 2 },
    { product_id: PRODUCTS.headphones.id, quantity: 1 },
  ],
}

/** The order subtotal cap (D-28): $999,999.99. 9999 × Headphones = 99,990,000¢. */
export const SUBTOTAL_CAP = 99_999_999
export const CAP_MESSAGE = 'The order subtotal must not exceed $999,999.99.'
/** 99,990,000 + 9 × 1000 = 99,999,000: under the cap. */
export const UNDER_CAP_CART: Cart = {
  customer_id: NOAH.id,
  items: [
    { product_id: PRODUCTS.headphones.id, quantity: 9999 },
    { product_id: PRODUCTS.usbC.id, quantity: 9 },
  ],
}
/** 99,990,000 + 10 × 1000 = 100,000,000: one cent over. */
export const OVER_CAP_CART: Cart = {
  customer_id: NOAH.id,
  items: [
    { product_id: PRODUCTS.headphones.id, quantity: 9999 },
    { product_id: PRODUCTS.usbC.id, quantity: 10 },
  ],
}

/**
 * An independent USD formatter for the test side, written with integer and string operations only, so a
 * bug in the app's formatMoney can't be mirrored here: 28785 → "$287.85", 99999000 → "$999,990.00".
 */
export function usd(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) throw new Error(`Not a cent amount: ${cents}`)
  const dollars = String(Math.trunc(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `$${dollars}.${String(cents % 100).padStart(2, '0')}`
}

/** A deduction as the UI shows it, with U+2212: "−$12.00". */
export function minus(cents: number): string {
  return `−${usd(cents)}`
}
