/**
 * The API's JSON, key for key: snake_case, with no renaming layer (ASSESSMENTS.md D-40). The record of
 * these keys is .claude/rules/70-api-contract.md. Money is integer cents and the SPA never does arithmetic
 * on it (D-02, D-09): every amount shown comes from one of these responses.
 */

/** Integer minor units (cents). */
export type Cents = number

export interface Category {
  slug: string
  name: string
}

export interface VendorRef {
  id: number
  name: string
}

/** The offer an order would be charged: the cheapest, ties to whoever reached the price first (D-32). */
export interface BestOffer {
  vendor: VendorRef
  unit_price: Cents
}

export interface Product {
  id: number
  name: string
  category: Category
  /** null: nobody sells it, so it can't be ordered. */
  best_offer: BestOffer | null
}

export interface Customer {
  id: number
  name: string
  orders_count: number
  is_loyal: boolean
}

/** One cart line as the API takes it. */
export interface CartLine {
  product_id: number
  quantity: number
}

/** The body of POST /api/cart/quote and POST /api/orders. */
export interface CartInput {
  customer_id: number
  items: CartLine[]
}

export type DiscountScope = 'line' | 'order'

export interface AppliedDiscount {
  rule_key: string
  label: string
  scope: DiscountScope
  amount: Cents
}

export interface LineItem {
  product: {
    id: number
    name: string
    category: Category
  }
  quantity: number
  unit_price: Cents
  line_subtotal: Cents
  discount_total: Cents
  line_total: Cents
  discounts: AppliedDiscount[]
}

/** The part of a quote that one vendor fulfils. */
export interface QuotedSubOrder {
  vendor: VendorRef
  subtotal: Cents
  discount_total: Cents
  total: Cents
  items: LineItem[]
}

export type SubOrderStatus = 'pending' | 'notified'

/** A stored sub-order adds the keys that need a persisted row. */
export interface PlacedSubOrder extends QuotedSubOrder {
  id: number
  status: SubOrderStatus
}

/**
 * A priced cart. A quote and a placed order share this shape (D-33); a quote leaves out the order-only
 * keys rather than sending them as null.
 */
export interface Quote<SubOrder extends QuotedSubOrder = QuotedSubOrder> {
  customer: {
    id: number
    name: string
  }
  currency: string
  subtotal: Cents
  discount_total: Cents
  total: Cents
  /** The applied discounts grouped by rule and label, summed by the server. */
  discounts: AppliedDiscount[]
  sub_orders: SubOrder[]
}

export interface Order extends Quote<PlacedSubOrder> {
  id: number
  /** ISO-8601 in UTC, for example 2026-12-07T18:30:00Z. */
  placed_at: string
}

/** Laravel's 422 `errors`: field path, such as `items.0.quantity`, to its messages. */
export type ValidationErrors = Record<string, string[]>
