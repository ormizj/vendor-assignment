import type { Customer, Order, Product, Quote } from '../api/types'

/*
 * Responses captured from the seeded API (`php artisan migrate:fresh --seed`), so the fixtures have the
 * backend's exact shape. The reference cart is Dana Loyal with USB-C cable × 12, Headphones × 2 and
 * Notebook × 3 (docs/BACKEND-ARCHITECTURE.md §7): total 28785, Vendor A 11685, Vendor B 17100.
 */

export const products: Product[] = [
  {
    id: 1,
    name: 'Headphones',
    category: {
      slug: 'electronics',
      name: 'Electronics',
    },
    best_offer: {
      vendor: {
        id: 2,
        name: 'Vendor B',
      },
      unit_price: 10000,
    },
  },
  {
    id: 2,
    name: 'Notebook',
    category: {
      slug: 'stationery',
      name: 'Stationery',
    },
    best_offer: {
      vendor: {
        id: 1,
        name: 'Vendor A',
      },
      unit_price: 500,
    },
  },
  {
    id: 3,
    name: 'USB-C cable',
    category: {
      slug: 'electronics',
      name: 'Electronics',
    },
    best_offer: {
      vendor: {
        id: 1,
        name: 'Vendor A',
      },
      unit_price: 1000,
    },
  },
  {
    id: 4,
    name: 'Wireless mouse',
    category: {
      slug: 'electronics',
      name: 'Electronics',
    },
    best_offer: {
      vendor: {
        id: 3,
        name: 'Vendor C',
      },
      unit_price: 2750,
    },
  },
  {
    id: 5,
    name: 'Ballpoint pens (10-pack)',
    category: {
      slug: 'stationery',
      name: 'Stationery',
    },
    best_offer: {
      vendor: {
        id: 3,
        name: 'Vendor C',
      },
      unit_price: 400,
    },
  },
  {
    id: 6,
    name: 'Desk lamp',
    category: {
      slug: 'home',
      name: 'Home',
    },
    best_offer: {
      vendor: {
        id: 3,
        name: 'Vendor C',
      },
      unit_price: 3200,
    },
  },
  {
    id: 7,
    name: 'Coffee mug',
    category: {
      slug: 'home',
      name: 'Home',
    },
    best_offer: {
      vendor: {
        id: 2,
        name: 'Vendor B',
      },
      unit_price: 1200,
    },
  },
  {
    id: 8,
    name: 'Wall clock',
    category: {
      slug: 'home',
      name: 'Home',
    },
    best_offer: null,
  },
]

export const customers: Customer[] = [
  {
    id: 1,
    name: 'Dana Loyal',
    orders_count: 3,
    is_loyal: true,
  },
  {
    id: 2,
    name: 'Noah New',
    orders_count: 0,
    is_loyal: false,
  },
]

/** POST /api/cart/quote for the reference cart, in this cart order. */
export const referenceCart = {
  customer_id: 1,
  items: [
    { product_id: 3, quantity: 12 },
    { product_id: 1, quantity: 2 },
    { product_id: 2, quantity: 3 },
  ],
}

export const referenceQuote: Quote = {
  customer: {
    id: 1,
    name: 'Dana Loyal',
  },
  currency: 'USD',
  subtotal: 33500,
  discount_total: 4715,
  total: 28785,
  discounts: [
    {
      rule_key: 'category',
      label: 'Electronics −10%',
      scope: 'line',
      amount: 3200,
    },
    {
      rule_key: 'loyalty',
      label: 'Loyal customer −5%',
      scope: 'order',
      amount: 1515,
    },
  ],
  sub_orders: [
    {
      vendor: {
        id: 1,
        name: 'Vendor A',
      },
      subtotal: 13500,
      discount_total: 1815,
      total: 11685,
      items: [
        {
          product: {
            id: 3,
            name: 'USB-C cable',
            category: {
              slug: 'electronics',
              name: 'Electronics',
            },
          },
          quantity: 12,
          unit_price: 1000,
          line_subtotal: 12000,
          discount_total: 1740,
          line_total: 10260,
          discounts: [
            {
              rule_key: 'category',
              label: 'Electronics −10%',
              scope: 'line',
              amount: 1200,
            },
            {
              rule_key: 'loyalty',
              label: 'Loyal customer −5%',
              scope: 'order',
              amount: 540,
            },
          ],
        },
        {
          product: {
            id: 2,
            name: 'Notebook',
            category: {
              slug: 'stationery',
              name: 'Stationery',
            },
          },
          quantity: 3,
          unit_price: 500,
          line_subtotal: 1500,
          discount_total: 75,
          line_total: 1425,
          discounts: [
            {
              rule_key: 'loyalty',
              label: 'Loyal customer −5%',
              scope: 'order',
              amount: 75,
            },
          ],
        },
      ],
    },
    {
      vendor: {
        id: 2,
        name: 'Vendor B',
      },
      subtotal: 20000,
      discount_total: 2900,
      total: 17100,
      items: [
        {
          product: {
            id: 1,
            name: 'Headphones',
            category: {
              slug: 'electronics',
              name: 'Electronics',
            },
          },
          quantity: 2,
          unit_price: 10000,
          line_subtotal: 20000,
          discount_total: 2900,
          line_total: 17100,
          discounts: [
            {
              rule_key: 'category',
              label: 'Electronics −10%',
              scope: 'line',
              amount: 2000,
            },
            {
              rule_key: 'loyalty',
              label: 'Loyal customer −5%',
              scope: 'order',
              amount: 900,
            },
          ],
        },
      ],
    },
  ],
}

/** The 201 from POST /api/orders for the reference cart, on a freshly seeded database. */
export const referenceOrder: Order = {
  id: 4,
  placed_at: '2026-12-07T22:15:56Z',
  customer: {
    id: 1,
    name: 'Dana Loyal',
  },
  currency: 'USD',
  subtotal: 33500,
  discount_total: 4715,
  total: 28785,
  discounts: [
    {
      rule_key: 'category',
      label: 'Electronics −10%',
      scope: 'line',
      amount: 3200,
    },
    {
      rule_key: 'loyalty',
      label: 'Loyal customer −5%',
      scope: 'order',
      amount: 1515,
    },
  ],
  sub_orders: [
    {
      id: 4,
      status: 'pending',
      vendor: {
        id: 1,
        name: 'Vendor A',
      },
      subtotal: 13500,
      discount_total: 1815,
      total: 11685,
      items: [
        {
          product: {
            id: 3,
            name: 'USB-C cable',
            category: {
              slug: 'electronics',
              name: 'Electronics',
            },
          },
          quantity: 12,
          unit_price: 1000,
          line_subtotal: 12000,
          discount_total: 1740,
          line_total: 10260,
          discounts: [
            {
              rule_key: 'category',
              label: 'Electronics −10%',
              scope: 'line',
              amount: 1200,
            },
            {
              rule_key: 'loyalty',
              label: 'Loyal customer −5%',
              scope: 'order',
              amount: 540,
            },
          ],
        },
        {
          product: {
            id: 2,
            name: 'Notebook',
            category: {
              slug: 'stationery',
              name: 'Stationery',
            },
          },
          quantity: 3,
          unit_price: 500,
          line_subtotal: 1500,
          discount_total: 75,
          line_total: 1425,
          discounts: [
            {
              rule_key: 'loyalty',
              label: 'Loyal customer −5%',
              scope: 'order',
              amount: 75,
            },
          ],
        },
      ],
    },
    {
      id: 5,
      status: 'pending',
      vendor: {
        id: 2,
        name: 'Vendor B',
      },
      subtotal: 20000,
      discount_total: 2900,
      total: 17100,
      items: [
        {
          product: {
            id: 1,
            name: 'Headphones',
            category: {
              slug: 'electronics',
              name: 'Electronics',
            },
          },
          quantity: 2,
          unit_price: 10000,
          line_subtotal: 20000,
          discount_total: 2900,
          line_total: 17100,
          discounts: [
            {
              rule_key: 'category',
              label: 'Electronics −10%',
              scope: 'line',
              amount: 2000,
            },
            {
              rule_key: 'loyalty',
              label: 'Loyal customer −5%',
              scope: 'order',
              amount: 900,
            },
          ],
        },
      ],
    },
  ],
}

/** POST /api/cart/quote for Noah New with 10 packs of pens: the quantity rule wins the line (D-31). */
export const bulkPensQuote: Quote = {
  customer: {
    id: 2,
    name: 'Noah New',
  },
  currency: 'USD',
  subtotal: 4000,
  discount_total: 200,
  total: 3800,
  discounts: [
    {
      rule_key: 'quantity',
      label: '10+ units −5%',
      scope: 'line',
      amount: 200,
    },
  ],
  sub_orders: [
    {
      vendor: {
        id: 3,
        name: 'Vendor C',
      },
      subtotal: 4000,
      discount_total: 200,
      total: 3800,
      items: [
        {
          product: {
            id: 5,
            name: 'Ballpoint pens (10-pack)',
            category: {
              slug: 'stationery',
              name: 'Stationery',
            },
          },
          quantity: 10,
          unit_price: 400,
          line_subtotal: 4000,
          discount_total: 200,
          line_total: 3800,
          discounts: [
            {
              rule_key: 'quantity',
              label: '10+ units −5%',
              scope: 'line',
              amount: 200,
            },
          ],
        },
      ],
    },
  ],
}
