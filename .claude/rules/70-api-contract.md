# API contract

The base path is `/api`. All requests and responses are JSON.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/products` | Products, each with its category and best offer (vendor, unit price) |
| GET | `/api/customers` | Seeded customers for the picker, including `is_loyal` |
| POST | `/api/cart/quote` | A dry run of the full pricing pipeline. Persists nothing. |
| POST | `/api/orders` | Place the order. Returns 201 with the created order. |
| GET | `/api/orders/{id}` | An order with its sub-orders, items and applied discounts |

The request body for both `/api/cart/quote` and `/api/orders`:
```json
{ "customer_id": 1, "items": [ { "product_id": 3, "quantity": 12 } ] }
```

## Conventions
- **Keys are snake_case.** The frontend's TypeScript types use the same keys, with no renaming layer.
- **Money is integer cents,** plus `"currency": "USD"` on the order. Percentages are basis points.
- Timestamps are in ISO-8601 format.
- Responses always come from API Resources, wrapped in `data` (Laravel's default).
- **Errors** use Laravel's standard shape, `{ "message": "...", "errors": { "items.0.quantity": ["..."] } }`.
  The status codes are:
  - 422 for validation failures, including a product with no offers and a `product_id` that appears
    twice in `items` (rejected, not merged; ASSESSMENTS.md D-14)
  - 404 for an unknown id
  - 500 never leaks a stack trace (`APP_DEBUG=false` outside local)
- The quote and order responses share the same shape for lines, discounts and sub-orders, so the review
  screen and the order screen use the same components.

## Change discipline
When an endpoint changes, update all of the following **in the same commit**:
- its FormRequest and Resource
- the frontend type in `api/types.ts`
- the feature tests
- this file
