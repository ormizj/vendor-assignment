# Backend architecture

This document explains how the Laravel API in `backend/` turns a cart into a priced, discounted order. That
order is split into one sub-order per vendor, and each vendor is notified through the queue. It is the
blueprint the code follows. When the code changes, update this document in the same commit.

**How to read it:**
- The brief is in [`ASSIGNMENT.md`](../ASSIGNMENT.md).
- The *why* behind each choice, and the alternatives we rejected, are in
  [`ASSESSMENTS.md`](../ASSESSMENTS.md). This document cites the entry (`D-NN`) instead of repeating it.
- The coding standards (style, query rules, test requirements) are in [`.claude/rules/`](../.claude/rules).
  The HTTP contract itself is in [`70-api-contract.md`](../.claude/rules/70-api-contract.md).

---

## 1. Requirements traceability

| Assignment item | Where it lives | Proved by |
|---|---|---|
| Backend 1: accept a cart input | The whole cart in each request body, with no server-side cart (D-41): `CartRequest` → `CartInput` DTO; `POST /api/cart/quote`, `POST /api/orders` | `CartValidationTest` |
| Backend 2 / Task 1: lowest price per product | `PriceResolver`, using the `VendorOffer::cheapestFirst` scope (a tie goes to the offer that reached that price first, D-35) | `PriceResolverTest` (one offer query, lowest price, tie-break); `VendorOfferPriceTimeTest` (the price clock); `PlaceOrderTest` › lowest price, tie-break |
| Backend 3 / Task 4 (bonus): apply discount rules dynamically | `DiscountEngine` with the tagged `DiscountRuleInterface` rules (D-05, D-06) | `DiscountEngineTest`, the rule tests, the reference cart |
| Bonus: quantity-based thresholds | `QuantityThresholdDiscountRule` | `QuantityThresholdDiscountRuleTest` (9 / 10 / 11 units) |
| Bonus: product category | `CategoryDiscountRule` | `CategoryDiscountRuleTest` |
| Bonus: `DiscountRuleInterface` with `CategoryDiscountRule`, `LoyaltyCustomerDiscountRule` | `app/Discounts/DiscountRuleInterface.php`; every rule implements it directly (D-16) | `CategoryDiscountRuleTest`, `LoyaltyCustomerDiscountRuleTest` |
| Backend 4 / Task 2: one main order, sub-orders grouped by vendor | `VendorGrouper` builds one `QuotedSubOrder` per vendor (D-20); `OrderPlacer` persists one `Order` and one `SubOrder` per group | `VendorGrouperTest`, `PlaceOrderTest` › vendor grouping |
| Backend 5 / Task 3: `NotifyVendorJob` per vendor sub-order | `OrderPlacer` dispatches it `afterCommit()` (D-08) | `PlaceOrderTest` › `Queue::assertPushed(NotifyVendorJob::class, 2)` for a two-vendor cart, and `Queue::pushed()` matched one to one with the order's sub-orders; `PlaceOrderTransactionTest` (no job survives a rollback) |
| Backend 6: log to `storage/logs/laravel.log` | `NotifyVendorJob::handle()` → `Log::info` on the default stack channel | `NotifyVendorJobTest` (`Log::spy()`) |
| Backend 7: bind the discount rules and resolve them dynamically | `config/discounts.php` → `DiscountServiceProvider` tags them `discount.rules` → `DiscountEngine` | `DiscountRegistrationTest`: config → tags, and an extra tagged rule → engine (§6.3) |
| Bonus tests: vendor grouping, lowest price, discount application, job dispatching | the test files in §10 | `PlaceOrderTest`, `VendorGrouperTest`, the rule tests, `DiscountEngineTest`, `NotifyVendorJobTest` |
| Frontend 1–6 (backend side) | `GET /api/products`, `GET /api/customers`, the quote endpoint, `POST /api/orders`, `GET /api/orders/{id}` | `CatalogTest`, `QuoteCartTest`, `ShowOrderTest` |

---

## 2. Request lifecycle

Both cart endpoints share one pipeline. The quote stops before anything is persisted, so the review screen
and the placed order cannot disagree (D-09).

```mermaid
sequenceDiagram
    autonumber
    participant SPA as React SPA
    participant C as OrderController
    participant A as PlaceOrder
    participant Q as QuoteCart
    participant P as PriceResolver
    participant E as DiscountEngine
    participant G as VendorGrouper
    participant O as OrderPlacer
    participant DB as Database
    participant J as NotifyVendorJob

    SPA->>C: POST /api/orders {customer_id, items}, optional Idempotency-Key
    Note over C: PlaceOrderRequest (CartRequest plus the Idempotency-Key header) validates first (422 on failure)
    C->>A: handle(CartInput, key)
    A->>Q: handle(CartInput)
    Q->>DB: load customer withCount(orders)
    Q->>P: resolve(CartInput)
    P->>DB: whereIn query on vendor_offers plus eager loads
    P-->>Q: list of PricedLine
    Q->>E: apply(lines, customer)
    E-->>Q: list of QuotedLine
    Q->>G: group(quoted lines)
    G-->>Q: list of QuotedSubOrder
    Q-->>A: Quote
    A->>O: place(Quote, ?IdempotencyKey)
    O->>DB: BEGIN, insert order, sub_orders, items, discounts
    Note over O,DB: with a key, the order is inserted with createOrFirst, and a key already held returns that order (a replay) with nothing written
    O->>J: dispatch per sub-order, afterCommit
    O->>DB: COMMIT
    Note over O,J: jobs are queued only after the commit succeeds
    O-->>A: Order
    Note over A: a replay whose cart fingerprint differs is a 422 on idempotency_key
    A->>DB: reload the order withDetails()
    A-->>C: PlacedOrder (the reloaded order, and whether it is a replay)
    C-->>SPA: 201 OrderResource (plus Idempotent-Replayed: true on a replay)
    J->>DB: queue worker runs handle()
    J->>J: Log::info Vendor notified of sub-order
```

`POST /api/cart/quote` goes through `CartQuoteController`, which calls `QuoteCart` directly (steps 3–12)
and returns `200` with a `QuoteResource`. It never reaches `OrderPlacer`.

**Each step is a class with one public method**, injected through the container. Each cart controller calls
exactly one action; the read-only endpoints each call one named model scope instead (D-20):

```
CartRequest ──► CartInput
                   │
       QuoteCart ──┤  PriceResolver::resolve()   → list<PricedLine>
                   │  subtotal ≤ $999,999.99?    → otherwise 422 on `items` (D-28)
                   │  DiscountEngine::apply()    → list<QuotedLine>
                   │  VendorGrouper::group()     → list<QuotedSubOrder>  → Quote
                   ▼
      PlaceOrder ──►  OrderPlacer::place(Quote, ?IdempotencyKey)  → Order  (DB::transaction + afterCommit jobs; D-38)
```

---

## 3. Domain model

```mermaid
erDiagram
    CATEGORIES ||--o{ PRODUCTS : contains
    PRODUCTS ||--o{ VENDOR_OFFERS : "offered as"
    VENDORS ||--o{ VENDOR_OFFERS : lists
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ SUB_ORDERS : "split into"
    VENDORS ||--o{ SUB_ORDERS : fulfils
    SUB_ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : "sold as"
    VENDORS ||--o{ ORDER_ITEMS : supplies
    ORDER_ITEMS ||--o{ ORDER_ITEM_DISCOUNTS : carries
```

| Table | Columns | Constraints and indexes |
|---|---|---|
| `vendors` | `id`, `name` | |
| `categories` | `id`, `name`, `slug` | `unique(slug)`. The discount config is keyed by slug (D-19) |
| `products` | `id`, `category_id`, `name` | FK |
| `vendor_offers` | `id`, `product_id`, `vendor_id`, `price`, `price_changed_at` (when the price was last set; `VendorOfferObserver` restarts it on a price change, D-35) | FKs; `unique(product_id, vendor_id)`; `index(product_id, price, price_changed_at)` for the lowest-price lookup in tie-break order |
| `customers` | `id`, `name` | |
| `orders` | `id`, `customer_id`, `currency`, `subtotal`, `discount_total`, `total`, `idempotency_key` and `idempotency_fingerprint` (both nullable, D-38), timestamps | FK; `unique(idempotency_key)`, the lock that keeps a repeated key to one order |
| `sub_orders` | `id`, `order_id`, `vendor_id`, `vendor_name`, `status`, `subtotal`, `discount_total`, `total`, timestamps | FKs; `unique(order_id, vendor_id)`: one sub-order per vendor per order |
| `order_items` | `id`, `sub_order_id`, `product_id`, `product_name`, `category_slug`, `category_name`, `vendor_id`, `quantity`, `unit_price`, `line_subtotal`, `discount_total`, `line_total` | FKs. These are **price and name snapshots** (D-04, D-29); `sub_orders.vendor_name` is one too |
| `order_item_discounts` | `id`, `order_item_id`, `rule_key`, `label`, `scope`, `amount` | FK |

- **Every foreign key column is indexed.** `foreignId()->constrained()` adds the constraint but no index on
  SQLite, so each one also gets `->index()`. Where a composite unique or index already starts with the
  column, that index covers it.
- **Money columns** (`price`, `subtotal`, `discount_total`, `total`, `unit_price`, `line_*`, `amount`) are
  `unsignedBigInteger` cents (D-02). `currency` is always `USD`.
- **Enums** (backed, cast on the models):
  - `SubOrderStatus { Pending, Notified }`. This is the job's idempotency flag (§5.6).
  - `DiscountScope { Line, Order }`
  - Orders have no status column: there is no lifecycle (payment, shipping) in scope (D-23). The order's
    `placed_at` in the API is its `created_at`.
- **Customer vs. user:** `customers` is its own table. The skeleton's `users` table is the framework's
  authentication default and is left untouched; nothing uses it, because there is no authentication (D-07).
- **Loyalty** is not a column. `Customer::is_loyal` is an accessor over `orders_count` (D-07). It counts
  **prior orders only** (D-18).

Every model has a factory. `DatabaseSeeder` builds the demo catalogue:
- three vendors and three categories (Electronics, Stationery, Home)
- overlapping offers, including two exact ties decided by who set the price first (D-35): the Notebook goes
  to Vendor A, which set it before Vendor C, and the ballpoint pens to Vendor C, which set it before Vendor A
- the products from the reference cart (§7)
- a product with no offers (the Wall clock). The catalogue lists it with `best_offer: null`, and ordering it
  is a 422 (D-26, D-32)
- a loyal customer (three seeded orders) and a new customer

The seeder runs `WithoutModelEvents`, so `VendorOfferObserver` doesn't fire. Each offer's `price_changed_at`
is set explicitly, a number of days before the seeding time, which decides the two ties.

Dana's three prior orders are fixed, not random (D-39): one Notebook from Vendor A at 500, one Coffee mug
from Vendor B at 1200 and one Desk lamp from Vendor C at 3200, placed 21, 14 and 7 days before seeding. Each
is what the API would have placed then: the cheapest vendor, at its price, with no discount rule covering
the product. Their sub-orders are `notified`.

The seeded orders are created with factories, not through `OrderPlacer`, so seeding dispatches no jobs. The
`Order` factory creates its sub-order and item too, so the rule that every order has at least one sub-order
holds for the seeded orders as well. It builds them with `has()`, so the seeder's `recycle()` reaches the
seeded vendors and products. A `SubOrder` created on its own gets a bare parent (`withoutSubOrders()`), so it
is that order's only sub-order.

---

## 4. Code layout

```
backend/app/
├── Http/
│   ├── Controllers/        ProductController, CustomerController, CartQuoteController, OrderController
│   ├── Requests/           CartRequest (shared by quote and order) → toCartInput();
│   │                       PlaceOrderRequest (the cart plus the Idempotency-Key header)
│   └── Resources/          ProductResource, CustomerResource, QuoteResource, OrderResource,
│                           SubOrderResource, OrderItemResource, AppliedDiscountResource
├── Actions/                QuoteCart (price → discount → group), PlaceOrder (quote → persist → load);
│                           the only classes a controller calls
├── Services/               PriceResolver, VendorGrouper, OrderPlacer: one pipeline step each
├── Discounts/
│   ├── DiscountRuleInterface.php, DiscountContext.php, AppliedDiscount.php, DiscountEngine.php
│   ├── DiscountSummary.php  the order-level summary, shared by the quote and the placed order
│   ├── BasisPoints.php      label text only: 1000 → "10%"
│   └── Rules/              QuantityThresholdDiscountRule, CategoryDiscountRule, LoyaltyCustomerDiscountRule
├── Data/                   readonly DTOs: CartInput, CartLine, PricedLine, Quote, QuotedSubOrder, QuotedLine,
│                           IdempotencyKey, PlacedOrder
├── Enums/                  SubOrderStatus, DiscountScope
├── Rules/HasAvailableOffer.php  validation: the product has at least one offer (D-26)
├── Support/Money.php       the only rounding and allocation code
├── Jobs/NotifyVendorJob.php
├── Models/                 Vendor, Category, Product, VendorOffer, Customer, Order, SubOrder,
│                           OrderItem, OrderItemDiscount (relations, casts, scopes, accessors only)
├── Observers/VendorOfferObserver.php  restarts price_changed_at when a price changes (D-35)
└── Providers/              AppServiceProvider, DiscountServiceProvider
backend/config/discounts.php
```

---

## 5. The pipeline, step by step

### 5.1 Validation: `CartRequest` → `CartInput`
One FormRequest serves both cart endpoints, so the quote and the order accept exactly the same input.

| Field | Rules |
|---|---|
| `customer_id` | `bail`, `required`, `integer:strict`, `exists:customers,id` |
| `items` | `bail`, `required`, `array`, `list` (a JSON array, not an object, D-37), `min:1`, `max:500` (`CartRequest::MAX_LINES`, Shopify's cart limit, D-34) |
| `items.*.product_id` | `bail`, `required`, `integer:strict`, `distinct` (duplicates are rejected, D-14), `exists:products,id`, and the `HasAvailableOffer` rule with the message "The product has no available offer." (D-26) |
| `items.*.quantity` | `bail`, `required`, `integer:strict`, `min:1`, `max:9999` (D-21). The integer bound for the money maths is the order subtotal cap below, not this |

`integer:strict` accepts only a JSON integer. Laravel's default `integer` rule, built for HTML forms, would
also take `"12"`, `12.0` and `true` (as 1), so those get 422 too (D-37).

`bail` stops at the first failing rule, so each bad `customer_id`, `product_id` or `quantity`, or an `items` that
isn't an array, gets exactly one message (`"quantity": "0"` says only "must be an integer", D-37).
Examples:
- an unknown id: `"items.0.product_id": ["The selected items.0.product_id is invalid."]`
- a product with no offers: `"items.0.product_id": ["The product has no available offer."]`
- a repeated id: every copy is flagged, so lines 0 and 1 of `[3, 3]` both get it, for example
  `"items.1.product_id": ["The items.1.product_id field has a duplicate value."]`

`toCartInput()` returns `CartInput { int $customerId; list<CartLine> $lines }`, where
`CartLine { int $productId; int $quantity }` keeps the cart order. Everything after this point works
with typed DTOs, never with the request array. `CartInput::fingerprint()` hashes the customer and the lines,
in cart order, for the idempotency check (§5.5).

**`POST /api/orders` only:** `PlaceOrderRequest` extends `CartRequest` with the optional `Idempotency-Key`
header. It is validated under `idempotency_key` as `nullable`, `string`, `max:255` (Stripe's limit), so a
longer key gets `"idempotency_key": ["The Idempotency-Key header field must not be greater than 255
characters."]`. An empty header counts as no key. A key in the body is never read (D-38).

### 5.2 `PriceResolver::resolve(CartInput): list<PricedLine>`
- **One offer query** for every cart product, with no per-product queries: `VendorOffer::whereIn('product_id', …)`
  with `product.category` and `vendor` eager-loaded (three batched queries, one per relation), ordered by the **`cheapestFirst` scope**
  (`orderBy('price')->orderBy('price_changed_at')->orderBy('vendor_id')`). The first offer per product is
  the best one, so the tie-break is part of the SQL and covered by a test: an equal price goes to the offer
  that reached it first, and only identical times fall back to the lowest vendor id (price-time priority,
  D-35).
- `GET /api/products` uses the same scope, through the `Product::bestOffer` has-one (eager-loading keeps the
  first, cheapest row per product), so the price shown in the catalogue is the price the order uses. The
  catalogue shows only that winning offer, not every vendor's (D-32).
- Output: one `PricedLine` per cart line, in cart order:
  ```
  PricedLine { productId, productName, categorySlug, categoryName,
               vendorId, vendorName, quantity, unitPrice, subtotal }   // subtotal = unitPrice × quantity
  ```
- If an offer disappeared between validation and resolution, the resolver throws a
  `ValidationException` keyed `items.N.product_id`, so the client still gets a 422, never a 500.
- **Subtotal cap (D-28).** Before any discount, `QuoteCart` sums the priced lines. Over `QuoteCart::MAX_SUBTOTAL`
  (99,999,999¢, $999,999.99, Stripe's USD maximum charge) it throws a `ValidationException` on `items`:
  "The order subtotal must not exceed $999,999.99." Prices are only known after pricing, so this can't be a
  FormRequest rule. The cap keeps every product in `Money` (at most 10⁸ × 10⁸) far below `PHP_INT_MAX`.

### 5.3 `DiscountEngine::apply(list<PricedLine>, Customer): list<QuotedLine>`
The engine is the **only** place the stacking policy lives (D-06). The rules never know about each other.
Its constructor takes `iterable<DiscountRuleInterface> $rules`, which is the lazy generator that
`$app->tagged()` returns, in config order.

**Stage 1, line rules (they compete):**
1. For each line, build `DiscountContext(customer, base: line.subtotal, line: line)`.
2. Call `apply()` on every rule whose `scope()` is `Line`, and **cap** each amount at the line subtotal, so
   a line never goes below 0.
3. Keep the **largest capped amount**. On equal amounts, the rule listed **earlier in
   `config('discounts.rules')`** wins (D-19). Capping first means rules compete on what the customer
   actually saves (D-25).
4. A result of 0¢ (a rule that applies but rounds to nothing, D-24) is not a discount: it isn't recorded
   and can't win a tie (D-25).

**Stage 2, order rules (they also compete):**
1. Calculate `postStage1Subtotal = Σ (line.subtotal − stage-1 discount)` (`$orderBase` in the code).
2. For each rule whose `scope()` is `Order`, build `DiscountContext(customer, base: postStage1Subtotal,
   line: null)`. Cap each amount at `postStage1Subtotal`, then keep the **largest**, with the same
   config-order tie-break and the same 0¢ rule. Order discounts don't stack with each other, just as line
   discounts don't (D-22).
3. **Allocate** the winning amount to the lines with `Money::allocate(amount, weights)`, where each weight
   is the line's value after stage 1. Each line gets its share as an `AppliedDiscount` with
   `scope = Order`. A share of 0 cents isn't recorded.
   - Because the amount is at most the sum of the weights, the largest-remainder method never gives a
     line more than its weight. No line goes below 0.

Output: `QuotedLine { PricedLine line; list<AppliedDiscount> discounts; int discountTotal; int total }`,
in cart order.

### 5.4 `VendorGrouper::group(list<QuotedLine>): list<QuotedSubOrder>`
**This is where the lines are grouped into vendor sub-orders** (assignment Task 2). It is a separate step so
that the grading point has its own class and its own test (D-20).
- There is one `QuotedSubOrder { vendorId; vendorName; list<QuotedLine> lines; subtotal; discountTotal;
  total }` per vendor, sorted by vendor id. The lines keep their cart order within a group.
- `QuoteCart` then builds `Quote { Customer customer; list<QuotedSubOrder> subOrders; subtotal;
  discountTotal; total; list<AppliedDiscount> discounts }`, where `discounts` is a summary grouped by
  `rule_key` and `label`, in the order each first appears: sub-orders by vendor id, then each line's own
  discounts in order (D-33).
- The totals are computed in the DTOs' named constructors (`QuotedSubOrder::fromLines()`,
  `Quote::fromSubOrders()`). Every total is a sum of the level below it, so
  `order = Σ sub-orders = Σ lines` holds by construction.

### 5.5 `OrderPlacer::place(Quote, ?IdempotencyKey): Order`
Inside a single `DB::transaction()`:
1. Create the `Order`: `customer_id`, `currency = USD`, and the quote totals. With an Idempotency-Key, the
   insert is `Order::createOrFirst(['idempotency_key' => …], …)`, which also stores the cart's fingerprint. If
   an order already holds the key, the unique index rejects the insert (inside a savepoint) and that order is
   returned as it is. It isn't `wasRecentlyCreated`, so steps 2 and 3 are skipped: a replay writes nothing
   and queues no job (D-38).
2. For each `QuotedSubOrder`, create a `SubOrder` (`status = Pending`), its `OrderItem` snapshots, and each
   item's `OrderItemDiscount` rows.
3. Call `NotifyVendorJob::dispatch($subOrder)->afterCommit()` for each sub-order. The jobs are queued only
   if the transaction commits. On a rollback, no job ever exists (D-08).

`PlaceOrder` then reads the committed order back through the `Order::withDetails()` scope, so the response
shows the stored snapshots. The scope eager-loads everything `OrderResource` touches: `customer`,
`subOrders.items` and `subOrders.items.discounts`, with sub-orders by vendor id and items and discounts by id
(the quote's order). `GET /api/orders/{id}` uses the same scope. `Model::shouldBeStrict()` turns any missed
relation into an exception, not an N+1 query (D-36).

Everything an order shows is a snapshot taken at placement: every amount, every discount label, and the
product, category and vendor names (D-29). The ids still point at the live catalogue rows, so renaming a
product or moving it to another category never rewrites a past order.

**Prices are recalculated at placement (D-17).** The order runs the pipeline against live offers. It never
trusts numbers from the client or from an earlier quote.

**Idempotency-Key (D-38).** `PlaceOrder::handle(CartInput, ?string $key): PlacedOrder` passes the key and
`CartInput::fingerprint()` to `OrderPlacer`. When the order comes back as a replay:
- If its stored fingerprint differs, the key was reused for another cart. That is a 422 on
  `idempotency_key`: "This Idempotency-Key was already used with a different cart."
- If it matches, the stored order is returned as it is, and `PlacedOrder::$replayed` is true. Its
  amounts are the stored ones, not the new quote's.

The repeat still goes through `PlaceOrderRequest` and `QuoteCart` before the key is looked up. So a replay
of a cart that has since become invalid gets that 422 instead of the stored order. For example, a product
may have lost its last offer, or a price rise may have pushed the subtotal over the cap. The new quote is
otherwise discarded (D-38, trade-offs).

`OrderController` answers 201 either way and adds `Idempotent-Replayed: true` to a replay. A concurrent
repeat takes the same path as a sequential one. Its insert blocks until the first commits (on the index entry
in MySQL or PostgreSQL, on the write lock in SQLite), then fails on the unique index and finds that order.
This is reasoning, not a test: the suite sends one request at a time. If the first request rolls back, its
key is never stored, so a retry with the same key places the order. The quote endpoint ignores the header.

### 5.6 `NotifyVendorJob`
- `implements ShouldQueue` and uses Laravel's `Illuminate\Foundation\Queue\Queueable` trait, which bundles
  `Dispatchable`, `InteractsWithQueue`, `Queueable` and `SerializesModels`. Its constructor takes the
  `SubOrder`.
- `public int $tries = 3; public array $backoff = [10, 60];`
- `handle()`:
  1. Reload the sub-order and its item count in one query (`withCount('items')`). The count is the number
     of order items, one per product, not the units. The vendor name is the sub-order's snapshot.
  2. If its status is already `Notified`, return. This makes the job idempotent.
  3. Call `Log::info('Vendor notified of sub-order', [order_id, sub_order_id, vendor_id, vendor_name,
     item_count, total])`. This goes to the default `stack` channel, so it lands in
     `storage/logs/laravel.log`.
  4. Set `status = Notified`. The sub-order's `updated_at` records when.
- After the third failure the job goes to `failed_jobs` and the sub-order stays `pending`;
  `php artisan queue:retry` reruns it safely (D-08).
- This is **at-least-once** delivery. If the worker dies between steps 3 and 4, a retry can log twice. For a
  log-based notification that is the right side to err on; a real integration would pass the sub-order id
  as an idempotency key.
- It runs on the `database` queue (`QUEUE_CONNECTION=database`). Start it with `php artisan queue:work`.

---

## 6. Discount rules

### 6.1 The contract (D-05, D-16)
```php
interface DiscountRuleInterface
{
    public function key(): string;                 // stable id: 'quantity', 'category', 'loyalty'
    public function scope(): DiscountScope;        // Line or Order
    public function apply(DiscountContext $context): ?AppliedDiscount;   // null = doesn't apply
}

final readonly class DiscountContext
{
    public function __construct(
        public Customer $customer,
        public int $base,              // cents the rule is applied to
        public ?PricedLine $line,      // set for Line scope, null for Order scope
    ) {}
}

final readonly class AppliedDiscount
{
    public function __construct(
        public string $ruleKey,        // 'category'
        public string $label,          // 'Electronics −10%'
        public DiscountScope $scope,
        public int $amount,            // cents, ≥ 0
    ) {}
}
```
Rules are **pure**: they make no database writes, have no side effects and do no hidden time lookups.

### 6.2 The rules

| Rule | `scope()` | Applies when | Amount | Config |
|---|---|---|---|---|
| `QuantityThresholdDiscountRule` | `Line` | `line.quantity` is at or above a tier; the highest tier met applies | `Money::percentOf(base, bp)` | `discounts.quantity.tiers` |
| `CategoryDiscountRule` | `Line` | `line.categorySlug` is in the map | `Money::percentOf(base, bp)` | `discounts.category` |
| `LoyaltyCustomerDiscountRule` | `Order` | `$context->customer->is_loyal` | `Money::percentOf(base, bp)` | `discounts.loyalty.basis_points` |

The quantity rule counts **one line's units**, never units of different products added together, and the
highest tier met sets one percentage for the whole line (D-31).

The loyalty rule **never decides who is loyal**. It only reads the accessor. What "loyal" means
(currently 3 or more prior orders) lives in `Customer::is_loyal` (D-07, D-18).

### 6.3 Registration and dynamic resolution (assignment backend requirement 7)
```php
// config/discounts.php
return [
    'rules' => [                                   // order = tie-break priority in both stages
        QuantityThresholdDiscountRule::class,
        CategoryDiscountRule::class,
        LoyaltyCustomerDiscountRule::class,
    ],
    'quantity' => ['tiers' => [10 => 500]],        // min quantity => basis points
    'category' => ['electronics' => 1000],         // category slug => basis points
    'loyalty'  => ['min_orders' => 3, 'basis_points' => 500],
];
```
```php
// DiscountServiceProvider::register()
$this->app->tag(Config::array('discounts.rules'), 'discount.rules');

$this->app->bind(
    DiscountEngine::class,
    fn (Application $app): DiscountEngine => new DiscountEngine($app->tagged('discount.rules')),
);
```
Each rule gets its parameters through Laravel's contextual `#[Config]` attribute, for example
`public function __construct(#[Config('discounts.category')] private readonly array $rates)`. There are no magic
numbers in the classes, and a unit test can call `new CategoryDiscountRule(['electronics' => 1000])`.

**Adding a rule** takes one class and one config line. For example, a weekend discount:
1. Write `WeekendDiscountRule implements DiscountRuleInterface`, with `scope()` returning `Order`. Inject a
   clock to keep the rule pure.
2. Add `WeekendDiscountRule::class` to `discounts.rules`.

`DiscountEngine`, `QuoteCart`, `OrderPlacer`, the controllers and the Resources don't change.

**How the test proves it** (`tests/Feature/Discounts/DiscountRegistrationTest.php`). The tags are
registered once, when the app boots, and `Container::tag()` only appends. So a test can't change
`config('discounts.rules')` afterwards and expect a new rule; re-registering the provider would tag every
rule twice. The proof therefore checks the two links in the chain separately, plus a control:
1. **Config → tags:** the classes behind `app()->tagged('discount.rules')` equal
   `config('discounts.rules')`, in the same order.
2. **Tags → engine → API:** the test tags a test-only `FakeOrderRule` (`app()->tag(FakeOrderRule::class,
   'discount.rules')`), then calls `POST /api/cart/quote`. The fake rule's discount appears in the
   response, and no production class was touched.
3. **Negative control:** without that `tag()` call, the same kind of quote has no discount at all, so the
   discount in step 2 comes from the tag and nothing else.

Together they show that a rule listed in config reaches the order pipeline with no code change.

---

## 7. Money (D-02)

All amounts are integer cents. All percentages are integer basis points (1000 = 10%). `App\Support\Money`
is the only class that rounds. Line discounts are rounded once per line. An order discount is rounded once
on the order, and then split into whole cents by `allocate`.

| Method | Behaviour |
|---|---|
| `percentOf(int $cents, int $bp): int` | Rounds to the nearest cent, an exact half up: `intdiv($cents * $bp + 5000, 10000)`. There is no minimum, so 5% of 9¢ (0.45¢) is 0¢ (D-24) |
| `allocate(int $amount, list<int> $weights): list<int>` | Largest-remainder method: floor each share `amount × wᵢ / Σw`, then give the leftover cents one at a time to the largest remainders, breaking ties by position. The result always sums to `amount`. If every weight is 0, every share is 0. |

Both methods throw `InvalidArgumentException` on a negative input (cents, basis points, amount or weight).

**Allocation leftover example:** `allocate(10, [1, 1, 1])` floors to `[3, 3, 3]`, which leaves 1 cent. The
remainders are equal, so the first line gets it: `[4, 3, 3]`.

### Reference cart, worked end to end
The customer is loyal, and the config is the one shown in §6.3. `30-discount-engine.md` requires this exact
cart as a test. `PlaceOrderTest` and `QuoteCartTest` assert it to the cent through the API, and
`DiscountEngineTest` asserts it at the engine.

| Line | Vendor | Subtotal | Stage 1 (best line rule) | After stage 1 | Loyalty share | Final |
|---|---|---|---|---|---|---|
| 12 × USB-C cable, Electronics | A | 12000 | category −1200 (beats quantity −600) | 10800 | −540 | **10260** |
| 2 × Headphones, Electronics | B | 20000 | category −2000 | 18000 | −900 | **17100** |
| 3 × Notebook, Stationery | A | 1500 | none | 1500 | −75 | **1425** |

- Post-stage-1 subtotal: 10800 + 18000 + 1500 = **30300**. Loyalty: `percentOf(30300, 500)` = **1515**.
- `allocate(1515, [10800, 18000, 1500])` = [540, 900, 75]. These divide exactly, so there is no leftover.
- Order: subtotal 33500, discount 4715, **total 28785**.
- Sub-orders: **Vendor A 11685** (10260 + 1425) and **Vendor B 17100**.

---

## 8. API surface

The endpoints, the request body, the conventions and the error codes are defined in
[`70-api-contract.md`](../.claude/rules/70-api-contract.md). In short: `GET /api/products`,
`GET /api/customers`, `POST /api/cart/quote`, `POST /api/orders` and `GET /api/orders/{id}`.

The contract file is the **record of the response keys**. The sample below illustrates it.

**The quote and the order share one shape**, so the frontend renders the review screen and the order screen
with the same components. Keys that need persisted rows appear **only on a placed order** and are left out
of a quote: `id`, `placed_at`, `sub_orders[].id` and `sub_orders[].status`. Stripe's legacy
upcoming-invoice preview did the same: it had the invoice's shape, without an `id` (its replacement stores
the preview and gives it one; our quote stores nothing). On the frontend, `Order extends Quote` (D-33).

```json
{
  "data": {
    "id": 42,
    "placed_at": "2026-12-07T18:30:00Z",
    "customer": { "id": 1, "name": "Dana Loyal" },
    "currency": "USD",
    "subtotal": 33500,
    "discount_total": 4715,
    "total": 28785,
    "discounts": [
      { "rule_key": "category", "label": "Electronics −10%", "scope": "line", "amount": 3200 },
      { "rule_key": "loyalty", "label": "Loyal customer −5%", "scope": "order", "amount": 1515 }
    ],
    "sub_orders": [
      {
        "id": 77,
        "status": "pending",
        "vendor": { "id": 1, "name": "Vendor A" },
        "subtotal": 13500,
        "discount_total": 1815,
        "total": 11685,
        "items": [
          {
            "product": { "id": 3, "name": "USB-C cable", "category": { "slug": "electronics", "name": "Electronics" } },
            "quantity": 12,
            "unit_price": 1000,
            "line_subtotal": 12000,
            "discount_total": 1740,
            "line_total": 10260,
            "discounts": [
              { "rule_key": "category", "label": "Electronics −10%", "scope": "line", "amount": 1200 },
              { "rule_key": "loyalty", "label": "Loyal customer −5%", "scope": "order", "amount": 540 }
            ]
          }
        ]
      }
    ]
  }
}
```

This is the reference cart from §7. For brevity, Vendor A's Notebook item and Vendor B's sub-order
(17100) are left out.

**Notes on the response shape:**
- `customer` in a quote or order response has no `is_loyal`. After the order is placed the flag can change,
  so the applied `discounts` are the record of what happened. `GET /api/customers` returns `is_loyal` and
  `orders_count` for the picker.
- `GET /api/products` returns each product with its category and `best_offer: { vendor, unit_price }`, from
  the same `cheapestFirst` scope. A product with no offers has `best_offer: null`, and the SPA can't add it
  (D-32).
- The order's `discounts` summary is grouped from the eager-loaded item discounts, by `rule_key` and
  `label`. The frontend never adds money up itself (D-33).

---

## 9. Errors

| Status | When | Source |
|---|---|---|
| 422 | Invalid cart: unknown or offer-less product, duplicate `product_id`, quantity not an integer from 1 to 9999, an id or quantity that isn't a JSON integer (`"12"`, `12.0`, `true`; D-37), `items` empty, not a list (D-37) or over 500 lines (D-34), unknown `customer_id`; a subtotal over $999,999.99 on `items` (D-28); an `Idempotency-Key` over 255 characters, or reused with a different cart (D-38) | `CartRequest`, `PlaceOrderRequest`, `QuoteCart` (the subtotal cap), `PriceResolver` (an offer gone since validation) and `PlaceOrder` (a reused key), using Laravel's standard `{message, errors}` shape |
| 404 | Unknown order id (`{"message": "Order not found."}`, never the model class); a non-numeric id, one longer than 18 digits, or an unknown `/api/*` route (Laravel's route-not-found message) | `findOrFail`, the route's `[0-9]{1,18}` constraint (D-27); JSON rendering in `bootstrap/app.php` (D-36) |
| 500 | An unexpected failure. The transaction rolls back and no job is queued | No stack trace leaks as long as `APP_DEBUG` is false, which a deployment must ensure: `config/app.php` defaults it to false when unset, and `.env.example` turns it on for local development |

**One origin, no CORS (D-30):** the Vite dev server proxies `/api` to `http://127.0.0.1:8000` (the e2e
suite moves it to its own API with `API_PROXY_TARGET`, D-51), and
`api/client.ts` calls relative `/api/...` paths, so the browser only ever talks to one origin. Laravel's
built-in `HandleCors` stays at its framework defaults (`api/*`, any origin, no credentials) and no
`config/cors.php` is published; nothing depends on it. In production a reverse proxy would serve the SPA and
`/api` from one host, the same arrangement.

---

## 10. Testing map

The coverage is required by [`50-testing.md`](../.claude/rules/50-testing.md). The folder follows what a
test needs, as set up in `tests/Pest.php`:
- **`tests/Unit`** is plain PHPUnit, with no app, container, config or database. It holds the pure classes,
  constructed by hand.
- **`tests/Feature`** boots the app with `RefreshDatabase` and uses factories, never the seeders. A test
  goes here when it needs config, the container, a model accessor or the database, even if it tests one
  class.
- **Shared fixtures** live in `tests/Pest.php`: `createVendors()` (Vendor A, B and C with ids 1, 2 and 3),
  `productWithOffers()`, and the reference cart's `referenceCatalogue()` and `referencePayload()`.
- **Each figure is asserted once per layer** (D-52). The reference cart is checked once in the engine and
  once over HTTP with its stored rows. A test that only restates another test, a constant or a framework
  feature is left out.

| File | Proves |
|---|---|
| `tests/Unit/Support/MoneyTest.php` | rounding half up; `allocate` sums exactly, including leftover cases (ties by position, otherwise the largest remainder) and the largest allowed subtotal; a zero weight gets no share, and no share exceeds its weight |
| `tests/Unit/Discounts/QuantityThresholdDiscountRuleTest.php` | 9 / 10 / 11 units (dataset); highest tier wins, whatever order the tiers are configured in; amount and label, including a fractional percentage; no tiers, no discount |
| `tests/Unit/Discounts/CategoryDiscountRuleTest.php` | a mapped category applies at any quantity, an unmapped one doesn't; the match is on the slug, not the name; amount and label |
| `tests/Unit/Discounts/DiscountEngineTest.php` | the engine built from hand-made rules, fed through the same rewindable generator `tagged()` returns: the reference cart; the best line rule wins whichever is listed first (category over quantity, and quantity over category at a higher rate); the quantity rule applies where no category rule does; line discounts never stack, are capped at the line subtotal and compared after capping; a line discount that rounds to 0¢ isn't recorded; the config-order tie-break in both stages; the best order rule wins on the post-stage-1 subtotal; allocation is weighted by post-stage-1 values and sums exactly, including a leftover case; a 0¢ share isn't recorded; no line below 0 |
| `tests/Feature/Orders/PriceResolverTest.php` | the cheapest offer wins, however recently it was set; an exact tie goes to the offer that reached that price first, and identical times to the lowest vendor id; cart order kept, with the product and category names; one offers query, four queries in all with the eager loads, for a five-product cart; a product with no offer makes `resolve()` throw a `ValidationException` keyed `items.N.product_id` (the HTTP 422 for that case comes from `HasAvailableOffer`, in `CartValidationTest`) |
| `tests/Feature/Models/VendorOfferPriceTimeTest.php` | `VendorOfferObserver`: creating an offer sets `price_changed_at`, an explicit time is kept (also with a new price), a price change restarts it, and saving the same price or another attribute keeps it; through `GET /api/products`, a vendor that matches a price later doesn't take the tie, and one that raises and drops back loses its place (D-35) |
| `tests/Unit/Orders/VendorGrouperTest.php` | one group per vendor, sorted by vendor id, each with exactly its own lines in cart order; no lines give no groups; the totals add up, including the `QuotedSubOrder::fromLines()` and `QuotedLine` sums |
| `tests/Feature/Discounts/LoyaltyCustomerDiscountRuleTest.php` | applies for a loyal customer and not otherwise; amount and label; the rate comes from `discounts.loyalty.basis_points` when resolved from the container (it reads the `is_loyal` accessor and the config, so it needs the app) |
| `tests/Feature/Discounts/CustomerLoyaltyTest.php` | `is_loyal` is false at 0 and 2 orders and true at 3 and 4; the minimum comes from `discounts.loyalty.min_orders`; only the customer's own orders count; reading it without `withCount('orders')` throws `MissingAttributeException` (D-36) |
| `tests/Feature/Discounts/DiscountRegistrationTest.php` | config → tags → engine → API, plus the untagged control (§6.3) |
| `tests/Feature/Orders/PlaceOrderTest.php` | vendor grouping; lowest price and the tie-break; discounts stored per item; order and sub-order totals; `Queue::assertPushed(NotifyVendorJob::class, 2)`, and `Queue::pushed()` matched one to one with the order's sub-orders; the reference cart, stored and as the exact 201 response (28785 / 11685 / 17100); all three rule types in one order, with quantity and category each winning a line and a leftover loyalty cent (13062 / 4512 / 8550); the quantity threshold at 9 / 10 / 11 units; a leftover cent split across vendor sub-orders; sub-orders stored `pending`; price and name snapshots; loyalty from prior orders only |
| `tests/Feature/Orders/CartValidationTest.php` | each 422 case, run against both cart endpoints with a dataset, each writing no rows and queueing no job: among them a string or boolean for any id or quantity, a float quantity (`1.5`, and `12.0` sent as raw JSON), and `items` sent as an object (D-37); quantities 1 and 9999 pass; every copy of a repeated id is flagged; the line cap (500 lines pass the count, 501 are rejected on `items`); the subtotal cap: exactly $999,999.99 is priced to the cent, and one cent over is rejected |
| `tests/Feature/Orders/QuoteCartTest.php` | the reference cart to the cent; the quote matches the placed order apart from the order-only keys, which it leaves out rather than sending as `null`; it writes no rows and queues no job; a customer who isn't loyal gets no loyalty discount |
| `tests/Feature/Orders/IdempotencyKeyTest.php` | the same key twice gives one order, a replay marked `Idempotent-Replayed`, and only the first request's two jobs (one per vendor sub-order); a replay returns the stored totals after a price change; a key reused with another cart is a 422 that writes nothing, and the same lines in another order count as another cart; a repeat is validated and priced before its key is looked up, so a cart that became invalid gets a 422; no key, or different keys, give separate orders; a blank key is no key; 255 characters pass and 256 fail; a key in the body is ignored; a rolled-back placement leaves the key free for a retry; the quote ignores the header (D-38) |
| `tests/Feature/Orders/PlaceOrderTransactionTest.php` | with the real (sync) queue: each vendor is notified once the order commits; a failure part-way (a `SubOrder::creating` hook throwing on Vendor B) writes nothing and notifies nobody. The test is built to fail without `afterCommit()` or without the transaction, though it doesn't run those variants |
| `tests/Feature/Orders/ShowOrderTest.php` | the order shape as exact JSON, with `placed_at` in ISO-8601 equal to `created_at`, a notified sub-order and the discount summary grouped from the stored rows; a JSON 404 "Order not found." for an unknown id; a JSON 404, not a 500, for a non-numeric id or one over 18 digits |
| `tests/Feature/CatalogTest.php` | products in id order with their category and best offer, including the price-time tie-break and `null` when nothing is offered; customers in id order with `orders_count` and `is_loyal`; exactly the contract keys for both |
| `tests/Feature/HealthCheckTest.php` | the skeleton's `/up` health route still answers (this test replaced the skeleton's `ExampleTest`) |
| `tests/Feature/Jobs/NotifyVendorJobTest.php` | `handle()` logs the message and context (`Log::spy()`), with the vendor name stored on the sub-order even after a rename (D-29), and marks the sub-order `Notified`; a second run is a no-op, and an already-notified sub-order isn't logged (it needs a persisted `SubOrder`). That the job is queued is proven by `Queue::assertPushed` in `PlaceOrderTest` |
| `tests/Feature/ApiErrorsTest.php` | a JSON 404 with a `message` for an unknown API route |

---

## 11. Out of scope, and where each would plug in

| Not built | Where it would go |
|---|---|
| Authentication | Replace the `customer_id` field with `$request->user()` in `CartRequest::toCartInput()` |
| Payments and stock | A step between `QuoteCart` and `OrderPlacer` inside `PlaceOrder` |
| Multiple currencies | A `currency` column on `vendor_offers`; `Money` would become a value object |
| Rules editable by an admin | A database-backed rule provider feeding the same `discount.rules` tag |
| Real vendor notifications (mail, webhook) | Only `NotifyVendorJob::handle()` changes |
| Pagination of products | `ProductController` returning `paginate()`; the seeded catalogue is small |
