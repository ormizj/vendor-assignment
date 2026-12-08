# Multi-vendor order processing

A Laravel API (`backend/`) and a React + TypeScript SPA (`frontend/`) for multi-vendor orders: lowest
vendor price per product, one sub-order per vendor, a queued vendor notification per sub-order, and a
dynamic discount rule engine. The brief is in [`ASSIGNMENT.md`](ASSIGNMENT.md); every design decision and
the alternatives we rejected are in [`ASSESSMENTS.md`](ASSESSMENTS.md). How the backend works (the request
lifecycle, the data model, the pricing and discount pipeline, and the vendor notifications) is in
[`docs/BACKEND-ARCHITECTURE.md`](docs/BACKEND-ARCHITECTURE.md).

## Prerequisites
- PHP 8.4.1 or newer and Composer (`composer.lock` pins Symfony 8.2 and Pest 5, which need it). The quickest install on macOS is Laravel's
  [php.new](https://php.new): `/bin/bash -c "$(curl -fsSL https://php.new/install/mac/8.4)"`
- Node.js 22.22.2 or later on the 22 line, 24.15 or later on the 24 line, or 26 or later (for the
  frontend; this is jsdom 31's range, which Vitest 5 also fits)
- No database server: the backend uses SQLite, and the queue uses the `database` driver.

## Backend
```sh
cd backend
composer install
cp .env.example .env
php artisan key:generate
touch database/database.sqlite
php artisan migrate:fresh --seed
php artisan serve            # http://localhost:8000
```

In a second terminal, run the queue worker that processes the vendor notifications:
```sh
cd backend
php artisan queue:work
```

### Seed data
`migrate:fresh --seed` builds a small demo catalogue:
- **Vendors:** Vendor A (id 1), Vendor B (id 2) and Vendor C (id 3).
- **Products:** products with overlapping offers, including:
  - Headphones (id 1)
  - Notebook (id 2), an exact price tie between A and C that goes to Vendor A, which set that price first
  - USB-C cable (id 3)
  - Ballpoint pens (id 5), an exact price tie between A and C that goes to Vendor C, which set that price
    first, despite A's lower id
  - Wall clock, which has no offers
- **Customers:** Dana Loyal (id 1) has three prior orders (ids 1 to 3: a Notebook, a Coffee mug and a Desk
  lamp), so she is loyal. Noah New (id 2) has none. Orders you place start at id 4.

### Try the API
The endpoints and response shapes are listed in
[`.claude/rules/70-api-contract.md`](.claude/rules/70-api-contract.md). The reference cart prices like this:
```sh
# Preview the prices; nothing is saved
curl -s -X POST localhost:8000/api/cart/quote -H 'Content-Type: application/json' -H 'Accept: application/json' \
  -d '{"customer_id":1,"items":[{"product_id":3,"quantity":12},{"product_id":1,"quantity":2},{"product_id":2,"quantity":3}]}'

# Place the order: 201, total 28785 cents, Vendor A 11685 and Vendor B 17100
curl -s -X POST localhost:8000/api/orders -H 'Content-Type: application/json' -H 'Accept: application/json' \
  -H 'Idempotency-Key: 3f1c9a7e-5b2d-4e8f-9c61-0a4b7d2e8f13' \
  -d '{"customer_id":1,"items":[{"product_id":3,"quantity":12},{"product_id":1,"quantity":2},{"product_id":2,"quantity":3}]}'
```
All money is in integer cents (`28785` is $287.85).

The `Idempotency-Key` header is optional. Sending the same request again with the same key returns the
same order, with the header `Idempotent-Replayed: true`, instead of placing a second one. The same key with
a different cart gets a 422 (ASSESSMENTS.md D-38).

### Vendor notifications
Placing an order queues one `NotifyVendorJob` per vendor sub-order. The jobs are queued only after the
order's database transaction commits. Each job is simulated with a log line, written once the queue worker
runs it:
```sh
cd backend
php artisan queue:work --stop-when-empty    # or leave `php artisan queue:work` running
grep "Vendor notified of sub-order" storage/logs/laravel.log
```
```
[2026-12-07 19:05:22] local.INFO: Vendor notified of sub-order {"order_id":4,"sub_order_id":4,"vendor_id":1,"vendor_name":"Vendor A","item_count":2,"total":11685}
```
A notified sub-order shows `"status": "notified"` in `GET /api/orders/{id}`. Running a job again does nothing.

### Discount policy
The two-stage model used by Shopify and Magento:
1. **Line discounts compete:** a quantity discount (10 or more units of the same product, 5%) and a
   category discount (Electronics, 10%). The larger one applies to the line; they never stack.
2. **Order discounts compete** on the subtotal after line discounts. The larger one applies; today that is
   the loyalty discount (5% for customers with 3 or more prior orders). It is split across the lines,
   and so across the vendor sub-orders, in proportion to their value, and always adds up to the exact
   cent.

Every amount is rounded to the nearest cent, half up, and there is no minimum discount. A rule is added
with one class and one line in `backend/config/discounts.php`. The reasoning and the rejected alternatives
are in [`ASSESSMENTS.md`](ASSESSMENTS.md):
- D-06: two-stage stacking
- D-07 and D-18: loyalty
- D-19 and D-22: ties
- D-24: rounding
- D-25: capping and 0¢ discounts
- D-31: what a quantity threshold counts
- D-21, D-28 and D-34: the limits on a cart (9999 units per line, a $999,999.99 subtotal, 500 lines)
- D-37: ids and quantities must be JSON integers (`"12"`, `12.0` and `true` get 422), and `items` a list
- D-38: `POST /api/orders` takes an optional `Idempotency-Key`, so a retried submit can't place a second order
- D-35: a price tie between vendors goes to the one that set that price first, not the lowest id

### Tests and quality checks
```sh
cd backend
php artisan test
vendor/bin/pint --test
vendor/bin/phpstan analyse --memory-limit=1G
```

## Frontend
The frontend needs the API from the steps above. In another terminal:
```sh
cd frontend
npm install
npm run dev                  # http://localhost:5173
```

The dev server forwards every `/api` request to `http://127.0.0.1:8000`, where `php artisan serve`
listens, so the browser sees one origin and there is no CORS setup and no API URL to configure
(ASSESSMENTS.md D-30). The end-to-end suite points it elsewhere with `API_PROXY_TARGET`, which only the dev
server reads.

### Using the app
1. **Shop (`/`).**
   - The product list shows each product's best vendor and unit price. The Wall clock has no offer and
     can't be added.
   - Choose a customer in the header: Dana Loyal is a loyal customer, and Noah New isn't.
   - Add products and set their quantities. After each pause in editing, the cart asks the API for a quote
     and shows each line's vendor, unit price, discounts and total, plus the order total.
2. **Review (`/review`).** The order is priced again by the server and grouped by vendor, with a
   **Place order** button.
3. **Order (`/orders/{id}`).**
   - The placed order and its vendor sub-orders. Each sub-order starts as "Pending notification".
   - Run the queue worker (above), then press **Refresh status** to see "Vendor notified".
   - The page reads `GET /api/orders/{id}`, so it survives a reload.

To try the reference cart, choose Dana Loyal and add a USB-C cable × 12, Headphones × 2 and a Notebook × 3.
The total is $287.85: Vendor A $116.85 and Vendor B $171.00, with "Electronics −10%" and "Loyal customer
−5%". Choose Noah New instead and the loyalty line disappears, leaving $303.00.

Every price, discount and total on screen comes from the API; the frontend only formats them. The cart is
saved in the browser's `localStorage`, so a reload keeps it. Placing an order gives up after 30 seconds
without an answer, and a retried **Place order** sends the same `Idempotency-Key`, so it can't place the
order twice.

```
frontend/src/
  api/         client.ts (the only fetch) and types.ts (the API's JSON, key for key)
  features/    products, cart, checkout (customer picker, quote, review, submit) and orders
  components/  shared display pieces, including the vendor breakdown on the review and order screens
  lib/         formatMoney and useRequest
```

The frontend decisions are in [`ASSESSMENTS.md`](ASSESSMENTS.md):
- D-09: prices come from a quote endpoint, never from the frontend
- D-32: the catalogue shows each product's winning offer, the price an order is charged
- D-33: the quote and the order share one shape, so the review and the order screen share components
- D-41: the cart lives in the browser and is sent whole with each request
- D-42: the stack and tooling
- D-43: one URL per screen
- D-44: the live quote in the cart, and what "applicable discounts" means
- D-45: the saved cart
- D-46: the customer picker
- D-47: where errors appear, and why the customer and the cart are locked while an order is placed
- D-48: smaller conventions: refreshing the order status, times, the catalogue currency, focus,
  discounts shown by the server's label (so a new rule needs no frontend change), and no runtime
  response validation
- D-49: placing an order gives up after 30 seconds, with the same safe retry

### Tests and quality checks
```sh
cd frontend
npm run lint                 # ESLint, then Prettier --check
npm run typecheck
npm test -- --run
npm run build
```

## End-to-end tests
[`e2e/`](e2e/README.md) holds a Playwright suite that drives the real application, from the browser
through the API, the queue and `laravel.log`. It covers every numbered requirement in `ASSIGNMENT.md` and
every decision in `ASSESSMENTS.md` that can be observed from outside. For the few that can't (such as
rules being resolved from config), `e2e/README.md` names the Pest test that covers them instead.

It starts its own API (`:8100`, with its own `e2e.sqlite`) and its own Vite server (`:5180`), so it doesn't
need the servers and database above and never touches them. You only need the backend and frontend
installed. Its vendor notifications go to the same `backend/storage/logs/laravel.log`, marked `e2e.INFO`
rather than `local.INFO`, so filter on that to tell them apart.
```sh
cd e2e
npm install
npx playwright install chromium
npm test                       # about 3 minutes; npm run report opens the results
npm run typecheck
npm run lint
```
`npx playwright test --grep @D-38` runs only the tests that prove one decision; `--grep @A-FE5` runs one
requirement. The tags are mapped in [`e2e/README.md`](e2e/README.md), and the reasoning is ASSESSMENTS.md
D-51.
