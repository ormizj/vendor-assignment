import { type APIRequestContext, type APIResponse, expect } from '@playwright/test'

/**
 * The API's response shapes, written from .claude/rules/70-api-contract.md rather than imported from the
 * frontend, so a drift between the contract and either app shows up here. Money is integer cents.
 */
export interface CategoryRef {
  slug: string
  name: string
}
export interface VendorRef {
  id: number
  name: string
}
export interface Product {
  id: number
  name: string
  category: CategoryRef
  best_offer: { vendor: VendorRef; unit_price: number } | null
}
export interface Customer {
  id: number
  name: string
  orders_count: number
  is_loyal: boolean
}
export interface Discount {
  rule_key: string
  label: string
  scope: 'line' | 'order'
  amount: number
}
export interface Item {
  product: { id: number; name: string; category: CategoryRef }
  quantity: number
  unit_price: number
  line_subtotal: number
  discount_total: number
  line_total: number
  discounts: Discount[]
}
export interface SubOrder {
  id?: number
  status?: 'pending' | 'notified'
  vendor: VendorRef
  subtotal: number
  discount_total: number
  total: number
  items: Item[]
}
export interface Quote {
  customer: { id: number; name: string }
  currency: string
  subtotal: number
  discount_total: number
  total: number
  discounts: Discount[]
  sub_orders: SubOrder[]
}
export interface Order extends Quote {
  id: number
  placed_at: string
  sub_orders: Required<SubOrder>[]
}
export interface ValidationError {
  message: string
  errors: Record<string, string[]>
}

export interface CartLine {
  product_id: number
  quantity: number
}
export interface Cart {
  customer_id: number
  items: CartLine[]
}

/** The JSON body of a response, unwrapped from Laravel's `data` envelope. */
export async function data<T>(response: APIResponse): Promise<T> {
  const body = (await response.json()) as { data: T }
  expect(Object.keys(body), 'a successful response is wrapped in data').toEqual(['data'])
  return body.data
}

export async function getProducts(request: APIRequestContext): Promise<Product[]> {
  const response = await request.get('/api/products')
  expect(response.status()).toBe(200)
  return data<Product[]>(response)
}

export async function getCustomers(request: APIRequestContext): Promise<Customer[]> {
  const response = await request.get('/api/customers')
  expect(response.status()).toBe(200)
  return data<Customer[]>(response)
}

export async function getCustomer(request: APIRequestContext, id: number): Promise<Customer> {
  const customer = (await getCustomers(request)).find((candidate) => candidate.id === id)
  if (customer === undefined) throw new Error(`No customer ${id}`)
  return customer
}

export function postQuote(request: APIRequestContext, body: unknown): Promise<APIResponse> {
  return request.post('/api/cart/quote', { data: body as object })
}

export async function quote(request: APIRequestContext, cart: Cart): Promise<Quote> {
  const response = await postQuote(request, cart)
  expect(response.status(), await response.text()).toBe(200)
  return data<Quote>(response)
}

export function postOrder(
  request: APIRequestContext,
  body: unknown,
  idempotencyKey?: string,
): Promise<APIResponse> {
  return request.post('/api/orders', {
    data: body as object,
    headers: idempotencyKey === undefined ? {} : { 'Idempotency-Key': idempotencyKey },
  })
}

export async function placeOrder(
  request: APIRequestContext,
  cart: Cart,
  idempotencyKey?: string,
): Promise<Order> {
  const response = await postOrder(request, cart, idempotencyKey)
  expect(response.status(), await response.text()).toBe(201)
  return data<Order>(response)
}

export async function getOrder(request: APIRequestContext, id: number | string): Promise<Order> {
  const response = await request.get(`/api/orders/${id}`)
  expect(response.status(), await response.text()).toBe(200)
  return data<Order>(response)
}

/** Every amount a quote or an order carries, for the "money is integer cents" checks (D-02). */
export function moneyFields(quote: Quote): number[] {
  return [
    quote.subtotal,
    quote.discount_total,
    quote.total,
    ...quote.discounts.map((discount) => discount.amount),
    ...quote.sub_orders.flatMap((subOrder) => [
      subOrder.subtotal,
      subOrder.discount_total,
      subOrder.total,
      ...subOrder.items.flatMap((item) => [
        item.unit_price,
        item.line_subtotal,
        item.discount_total,
        item.line_total,
        ...item.discounts.map((discount) => discount.amount),
      ]),
    ]),
  ]
}
