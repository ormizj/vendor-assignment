---
paths:
  - "backend/**"
---

# Laravel conventions

## PHP style
- Every PHP file starts with `declare(strict_types=1);`.
- Type every property, parameter and return. Use `readonly` classes or properties for DTOs and value objects
  (for example `CartLine`, `PricedLine` and `AppliedDiscount`).
- Use backed enums for statuses and fixed sets, such as `SubOrderStatus` and `DiscountScope`.
  Never use string literals for them.
- Formatting must be Pint-clean (`vendor/bin/pint`). Static analysis must be Larastan-clean at level 6 or
  higher (`vendor/bin/phpstan`).

## Where code goes
- **Controllers are thin:** they get a FormRequest, call one service or action, and return a Resource. They
  contain no business logic and build no queries. A read-only endpoint with nothing to orchestrate (a list,
  or one record by id) may call one named model scope that holds its eager loads
  (`Product::query()->forCatalogue()->get()`).
- **FormRequests** validate all input. That covers:
  - existence (`exists:products,id`)
  - JSON integers only (`integer:strict`) for ids and quantities, never `"12"`, `12.0` or `true`, and
    `items` as a `list` (D-37)
  - quantities from 1 to 9999 (D-21)
  - no duplicate product ids: a repeated `product_id` is rejected with 422, not merged (D-14)
- **API Resources** shape every response. Never return a raw model or array from a controller.
- **Business logic** lives in `app/Services` or `app/Actions`. **Models** contain only relations, casts,
  scopes and accessors.
- `Model::shouldBeStrict(! app()->isProduction())` goes in `AppServiceProvider`, so lazy loading, missing
  attributes and silent mass-assignment drops fail loudly.

## Data and queries
- **Lowest-price selection:** fetch the offers for all cart products in **one query** (`whereIn`). Pick the
  minimum price per product. Break ties deterministically by **price-time priority**: the earliest
  `price_changed_at`, then the lowest vendor id (D-35). `VendorOfferObserver` restarts
  `price_changed_at` on a price change. The tie-break is covered by a test.
- Eager-load everything a Resource touches (`with`, `withCount`). There must be no N+1 queries.
- Order items **snapshot** `vendor_id`, `unit_price`, `line_subtotal`, `discount_total` and `line_total` at
  the time of the order, plus `product_name`, `category_slug` and `category_name`; sub-orders snapshot
  `vendor_name` (D-29). A later change to an offer or to the catalogue must never change a past order.
- Create the Order, SubOrders and OrderItems inside **`DB::transaction()`**. Dispatch jobs **after commit**
  (see `40-jobs-queue.md`).
- With an `Idempotency-Key`, insert the order with `createOrFirst` on the key's unique index, so a repeat,
  even a concurrent one, finds the existing order instead of placing a second one (D-38).

## Schema
- Every relation has a foreign key constraint, and every lookup column has an index.
- Vendor offers have `unique(product_id, vendor_id)`.
- Money columns are integer cents (`unsignedBigInteger`), never `float` or `double`.
- Provide factories for every model. The seeders build a realistic demo: several vendors per product with
  overlapping prices (including two ties decided by who set the price first), at least two categories, a
  loyal customer and a new customer.

## Configuration
- Tunable numbers live in `config/discounts.php`: thresholds, basis points, the loyalty minimum and the
  category map. No magic numbers in classes.
- Read configuration only with `config()`, never `env()` outside config files.
