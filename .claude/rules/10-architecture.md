# Architecture

## Layout
```
backend/    Laravel API (PHP), Pest tests
frontend/   Vite + React + TypeScript SPA, Vitest tests
e2e/        Playwright end-to-end suite on an isolated stack (D-51)
docs/       Architecture narrative (BACKEND-ARCHITECTURE.md)
ASSIGNMENT.md  ASSESSMENTS.md  README.md
```
- `docs/BACKEND-ARCHITECTURE.md` is the blueprint for the backend: the lifecycle, the schema, each
  pipeline step and the response shape. Build to it, and update it when the design changes.
- The root README holds the setup steps, one command per step, for the backend, the queue worker and the
  frontend.
- The two apps talk **only** over the HTTP API described in `70-api-contract.md`.

## Money
- Money is stored as **integer minor units (cents)** everywhere: database columns (`unsignedBigInteger`),
  PHP `int`, JSON numbers and TypeScript `number`. Never use floats or `decimal` arithmetic in PHP.
- Percentages are stored as **basis points** (`int`, where 1000 = 10%), so they stay integers too.
- Rounding happens in **one** helper, `App\Support\Money`, which rounds half up. Line discounts are rounded
  per line; an order discount is rounded once and split with `Money::allocate`. Nothing else rounds.
- The frontend formats cents for display in one helper. It never does arithmetic on money.

## Domain flow
```
CartInput (validated DTO)
  → PriceResolver      picks the lowest vendor offer per product (one offer query, batched eager loads)
  → DiscountEngine     two-stage: line rules, then order rules allocated pro-rata
  → VendorGrouper      one QuotedSubOrder per vendor → Quote
  → OrderPlacer        one Order, one SubOrder per vendor, OrderItems with price snapshots, in a transaction
  → NotifyVendorJob    one per SubOrder, dispatched after commit
```
- `POST /api/cart/quote` runs the same pipeline **without persisting anything**, so the review screen and
  the placed order can never disagree.
- Each step is a class with one public method, injected through the container. Controllers only orchestrate.
