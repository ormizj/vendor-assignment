# API contract

The base path is `/api`. All requests and responses are JSON.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/products` | Products, each with its category and best offer (vendor, unit price) |
| GET | `/api/customers` | Seeded customers for the picker, including `is_loyal` |
| POST | `/api/cart/quote` | A dry run of the full pricing pipeline. Persists nothing. |
| POST | `/api/orders` | Place the order. Returns 201 with the created order. Takes an optional `Idempotency-Key` header (below). |
| GET | `/api/orders/{id}` | An order with its sub-orders, items and applied discounts |

The request body for both `/api/cart/quote` and `/api/orders`:
```json
{ "customer_id": 1, "items": [ { "product_id": 3, "quantity": 12 } ] }
```

## Idempotency (`POST /api/orders`, ASSESSMENTS.md D-38)
- **Header:** `Idempotency-Key: <any string up to 255 characters>`, for example a UUID v4. It is optional. A
  missing or empty header means every request places a new order. A key in the body is ignored.
- **The same key with the same cart** (the same `customer_id`, and the same lines in the same order) returns
  `201` with the order the key first placed, read from the database, and the header
  `Idempotent-Replayed: true`. Nothing is written, nothing is queued, and the amounts are the stored ones.
  The repeat is still validated and priced first, though. If the cart is no longer valid, for example a
  product lost its last offer, the repeat gets that 422, not the stored order.
- **The same key with a different cart** is a `422` on `idempotency_key`: "This Idempotency-Key was already
  used with a different cart."
- A request that fails before its order commits (any 422, or a 500 during placement) stores no key, so it
  can be retried with the same key. Once the order has committed, a retry with the key replays it.
- `POST /api/cart/quote` ignores the header, because it writes nothing.

## Conventions
The reasoning is in ASSESSMENTS.md: D-02 for money, D-40 for the rest.
- **Keys are snake_case.** The frontend's TypeScript types use the same keys, with no renaming layer.
- **Money is integer cents,** plus `"currency": "USD"` on the order. Percentages are basis points.
- Timestamps are ISO-8601 in UTC with a `Z` suffix, for example `2026-12-07T18:30:00Z`.
- Responses always come from API Resources, wrapped in `data` (Laravel's default).
- **Errors** use Laravel's standard shape, `{ "message": "...", "errors": { "items.0.quantity": ["..."] } }`.
  The status codes are:
  - 422 for validation failures:
    - an empty `items`, or `items` sent as a JSON object instead of an array ("The items field must be a
      list.", D-37)
    - more than 500 lines in `items` ("The items field must not have more than 500 items.", D-34)
    - a quantity that is not an integer from 1 to 9999 (D-21)
    - an unknown `customer_id` or `product_id`
    - a product with no offers
    - a `product_id` that appears twice in `items` (rejected, not merged; ASSESSMENTS.md D-14)
    - an id or quantity that isn't a JSON integer: `"12"`, `12.0` and `true` are rejected, not coerced
      ("… must be an integer.", D-37)
    - a cart whose subtotal is over $999,999.99, which gets 422 on `items`: "The order subtotal must not
      exceed $999,999.99." (D-28)
    - on `POST /api/orders`, an `Idempotency-Key` over 255 characters, or one already used with a different
      cart, which gets 422 on `idempotency_key` (D-38)
  - 404 for an unknown id, as `{ "message": "Order not found." }`; the model class is never named. A
    non-numeric id, or one longer than 18 digits, never matches the route, so it gets the route-not-found 404 below
  - 500 never leaks a stack trace (`APP_DEBUG=false` outside local)
  - 404 for an unknown `/api/*` route too, still as JSON, never an HTML page
- The quote and order responses share the same shape for lines, discounts and sub-orders, so the review
  screen and the order screen use the same components.

## Response shapes (the record of keys; `api/types.ts` mirrors these)
Money is integer cents. Every key listed is always present unless marked *order only*.

- **Product:** `id`, `name`, `category {slug, name}`, `best_offer {vendor {id, name}, unit_price} | null`.
  `null` means the product has no offers and can't be ordered.
- **Customer** (in `GET /api/customers`): `id`, `name`, `orders_count`, `is_loyal`.
- **Quote / Order:**
  - `customer {id, name}`. There is no `is_loyal` here: the applied discounts are the record.
  - `currency`, `subtotal`, `discount_total`, `total`
  - `discounts[]`: a summary grouped by `rule_key` and `label`, in the order each first appears
    (sub-orders by vendor id, then each line's discounts; D-33)
  - `sub_orders[]`
  - *order only:* `id`, `placed_at` (the order's `created_at`)
- **Sub-order:** `vendor {id, name}`, `subtotal`, `discount_total`, `total`, `items[]`. *Order only:* `id`,
  `status` (`pending` | `notified`).
- **Item:** `product {id, name, category {slug, name}}`, `quantity`, `unit_price`, `line_subtotal`,
  `discount_total`, `line_total`, `discounts[]`.
- **Discount:** `rule_key`, `label`, `scope` (`line` | `order`), `amount`.

A quote leaves out the *order only* keys; it doesn't send them as `null`. A worked sample is in
`docs/BACKEND-ARCHITECTURE.md` §8.

## Change discipline
When an endpoint changes, update all of the following **in the same commit**:
- its FormRequest and Resource (and any header it reads, such as `Idempotency-Key`)
- the frontend type in `api/types.ts`
- the feature tests
- this file
