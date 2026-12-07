---
paths:
  - "backend/tests/**"
  - "frontend/src/**/*.test.ts"
  - "frontend/src/**/*.test.tsx"
---

# Testing

## Backend: Pest
- Write tests with `describe` and `it`, and assert with `expect()`. Use datasets for threshold boundaries
  (for example 9, 10 and 11 units).
- **Choose the folder by what the test needs** (`tests/Pest.php`):
  - `tests/Unit` is plain PHPUnit, with no app, config, container or database. Use it for pure classes
    built by hand: `Money`, the engine, `VendorGrouper`, and the quantity and category rules.
  - `tests/Feature` boots the app with `RefreshDatabase`. Use it for anything that touches config, the
    container, a model accessor or the database, even if it tests a single class. That includes the
    loyalty rule, `is_loyal`, the job and the rule registration.
- Use factories. Never depend on seeders or on state from another test.
- Name a test after the behaviour it checks: `it('selects the lowest offer per product')`, not
  `test_case_3`.

### Required coverage (assignment bonus)
**Feature tests for `POST /api/orders`:**
- **Vendor grouping:** N distinct vendors give N sub-orders, each containing exactly its own items.
- **Lowest-price selection:** the cheapest offer is chosen. A tie goes to the offer that reached that price
  first, even against a lower vendor id, and identical times go to the lowest vendor id. A price change
  restarts the offer's clock.
- **Discount application:** discounts are stored per item, and the totals on the order and each sub-order
  are correct. Each line rule wins a line in at least one order: quantity on a line no category rule
  covers, and category where both apply.
- **Job dispatching:** `Queue::assertPushed(NotifyVendorJob::class, N)`, with a closure that checks each job
  carries the correct sub-order.
- **Validation:** each of these returns 422:
  - an unknown product, a product with no offers, or a duplicate product
  - a quantity of 0 or 10000, or a non-integer quantity
  - an empty cart, or `items` sent as an object
  - an id or quantity sent as `"12"`, `12.0` or `true` (D-37)
- **Quote endpoint:** returns the same numbers as the placed order, and writes no rows.
- **Idempotency-Key** (D-38):
  - the same key twice places one order and queues one set of jobs, and the repeat is marked
    `Idempotent-Replayed`
  - the same key with a different cart returns 422 and writes nothing
  - a failed placement leaves the key free for a retry
- **The reference cart** from `30-discount-engine.md` asserts the exact cents: 28785, 11685 and 17100.

**Class-level tests** (Unit or Feature, by the folder rule above; the exact files are in
`docs/BACKEND-ARCHITECTURE.md` §10):
- Each rule:
  - applies at its threshold or category
  - doesn't apply otherwise
  - produces the correct amount and label
- The engine:
  - the best line discount wins, and so does the best order discount; ties go to config order
  - order discounts are allocated pro-rata and add up exactly, including a rounding-leftover case
  - a total is never below 0
- `VendorGrouper`: one group per vendor, each with exactly its own lines.
- Registration: the rules in `config('discounts.rules')` are what's tagged, and an extra tagged rule reaches
  the quote endpoint with no engine change.
- The `is_loyal` accessor: false at 2 orders, true at 3.
- `NotifyVendorJob::handle()` logs the expected message and context (`Log::spy()`), and is idempotent.

### Rules
- Every bug fix comes with a regression test that fails before the fix.
- Never weaken or delete an assertion to make a test pass. Fix the code, or explain why the test was wrong.

## Frontend: Vitest and React Testing Library
- Keep it light, focused on behaviour:
  - the cart reducer (add, change quantity, remove, minimum quantity)
  - the order submit flow: the button is disabled while pending, an error is shown, and a success screen
    shows the sub-orders
- Mock the API at the `api/client.ts` boundary. Query by role or label, not by class name.
