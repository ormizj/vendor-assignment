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
- Use `RefreshDatabase` and factories. Never depend on seeders or on state from another test.
- Name a test after the behaviour it checks: `it('selects the lowest offer per product')`, not
  `test_case_3`.

### Required coverage (assignment bonus)
**Feature tests for `POST /api/orders`:**
- **Vendor grouping:** N distinct vendors give N sub-orders, each containing exactly its own items.
- **Lowest-price selection:** the cheapest offer is chosen, and a tie goes to the lowest vendor id.
- **Discount application:** discounts are stored per item, and the totals on the order and each sub-order
  are correct.
- **Job dispatching:** `Queue::assertPushed(NotifyVendorJob::class, N)`, with a closure that checks each job
  carries the correct sub-order.
- **Validation:** unknown product, quantity of 0, non-integer quantity and empty cart each return 422.
- **Quote endpoint:** returns the same numbers as the placed order, and writes no rows.
- **The reference cart** from `30-discount-engine.md` asserts the exact cents: 28785, 11685 and 17100.

**Unit tests:**
- Each rule:
  - applies at its threshold or category
  - doesn't apply otherwise
  - produces the correct amount and label
- The engine:
  - the best line discount wins
  - order discounts are allocated pro-rata and add up exactly, including a rounding-leftover case
  - a total is never below 0
  - a rule added only in config is picked up without any engine change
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
