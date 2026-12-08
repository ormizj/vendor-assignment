import { expect, test } from '@playwright/test'
import { data, getCustomers, getProducts, type Product } from '../../support/api'
import { resetDatabase } from '../../support/backend'
import { API_URL } from '../../support/env'
import { DANA, NOAH, PRODUCTS } from '../../support/seed'

/**
 * GET /api/products and GET /api/customers against the seeded database: each product's winning offer
 * (ASSIGNMENT backend 2, D-03, D-32, D-35) and the customers with their loyalty (D-07).
 */
test.use({ baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } })
test.beforeAll(() => resetDatabase())

test.describe('GET /api/products', () => {
  test(
    'lists every seeded product with exactly the contract keys',
    { tag: ['@A-FE1', '@D-32', '@D-40'] },
    async ({ request }) => {
      const products = await getProducts(request)

      expect(products.map((product) => product.name)).toEqual(
        Object.values(PRODUCTS).map((product) => product.name),
      )
      for (const product of products) {
        expect(Object.keys(product).sort()).toEqual(['best_offer', 'category', 'id', 'name'])
        expect(Object.keys(product.category).sort()).toEqual(['name', 'slug'])
        if (product.best_offer !== null) {
          expect(Object.keys(product.best_offer).sort()).toEqual(['unit_price', 'vendor'])
          expect(Object.keys(product.best_offer.vendor).sort()).toEqual(['id', 'name'])
        }
      }
    },
  )

  test(
    'gives each product its lowest offer, with integer cents',
    { tag: ['@A-BE2', '@A-FE3', '@D-02', '@D-03', '@D-32'] },
    async ({ request }) => {
      const products = await getProducts(request)
      const expected: Product[] = Object.values(PRODUCTS).map((product) => ({
        id: product.id,
        name: product.name,
        category: { ...product.category },
        best_offer:
          product.vendor === null
            ? null
            : { vendor: { ...product.vendor }, unit_price: product.price },
      }))

      expect(products).toEqual(expected)
      for (const product of products) {
        if (product.best_offer !== null)
          expect(Number.isInteger(product.best_offer.unit_price)).toBe(true)
      }
    },
  )

  test(
    'breaks an exact price tie by who set the price first, not by vendor id',
    { tag: ['@A-BE2', '@D-35'] },
    async ({ request }) => {
      const products = await getProducts(request)
      const byName = (name: string) => products.find((product) => product.name === name)

      // Notebook: A and C both at 500; A set it first, so A wins.
      expect(byName('Notebook')?.best_offer).toEqual({
        vendor: { id: 1, name: 'Vendor A' },
        unit_price: 500,
      })
      // Pens: A and C both at 400; C set it first, so C wins although A has the lower id.
      expect(byName('Ballpoint pens (10-pack)')?.best_offer).toEqual({
        vendor: { id: 3, name: 'Vendor C' },
        unit_price: 400,
      })
    },
  )

  test(
    'lists a product nobody sells with best_offer null, and never exposes every offer',
    { tag: ['@D-26', '@D-32'] },
    async ({ request }) => {
      const response = await request.get('/api/products')
      const raw = await response.text()
      const products = await data<Product[]>(response)

      expect(products.find((product) => product.name === 'Wall clock')?.best_offer).toBeNull()
      expect(raw).not.toContain('"offers"')
      expect(raw).not.toContain('price_changed_at')
    },
  )

  test('answers JSON, with no API version prefix', { tag: ['@D-40'] }, async ({ request }) => {
    const response = await request.get('/api/products')
    expect(response.headers()['content-type']).toContain('application/json')
    expect((await request.get('/api/v1/products')).status()).toBe(404)
  })
})

test.describe('GET /api/customers', () => {
  test(
    'lists the seeded customers with their order count and loyalty',
    { tag: ['@D-07', '@D-46'] },
    async ({ request }) => {
      const customers = await getCustomers(request)

      expect(customers).toEqual([{ ...DANA }, { ...NOAH }])
      for (const customer of customers) {
        expect(Object.keys(customer).sort()).toEqual(['id', 'is_loyal', 'name', 'orders_count'])
      }
    },
  )
})
