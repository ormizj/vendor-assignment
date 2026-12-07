# Assessments: design decisions

This file records each design choice in the project: what we decided, why, and what we rejected. It is
written for reviewers. Each entry follows this format:

> **Decision**: what we chose · **Context**: the problem · **Options considered** · **Why** · **Trade-offs**

When a later decision changes an earlier one, the earlier entry is updated and the change is noted.

---

## D-01: Monorepo with a separate API (`backend/`) and SPA (`frontend/`)
**Decision:** We use a Laravel API in `backend/` and a Vite + React + TypeScript SPA in `frontend/`, in a
single repository.

**Context:** The assignment asks for a React frontend that submits "through the Laravel API".

**Options considered:**
- a separate SPA
- Laravel with Inertia and React (one app)
- an SPA in plain JavaScript

**Why:** A separate SPA makes the API boundary explicit and testable, and it matches the wording of the
assignment. TypeScript keeps the frontend types in step with the API Resources.

**Trade-offs:** There are two dev servers to run, and CORS has to be configured. The README covers both.

## D-02: Money as integer minor units
**Decision:** All money is stored as integer cents: in the database, in PHP, in JSON and in TypeScript.
Percentages are stored as basis points. Rounding (half up, per line) happens in one helper.

**Context:** Pricing, discounts and per-vendor totals must add up exactly.

**Options considered:**
- integer cents
- `decimal` columns with BCMath
- floats

**Why:** This is the industry standard; Stripe and Shopify's APIs both express amounts in minor units.
Integer arithmetic is exact and easy to test. Floats cause errors like 0.1 + 0.2 ≠ 0.3.

**Trade-offs:** Every display has to format the value (`formatMoney`). The design assumes a single currency
(USD).

## D-03: Lowest-price selection and tie-break
**Decision:** For each product, the system picks the vendor offer with the lowest unit price. When two offers
tie, the lowest vendor id wins. All cart products are resolved in one query.

**Context:** This is requirement 1, "calculate the best price per product". The assignment doesn't say what
happens when two vendors charge the same price.

**Why:** A deterministic tie-break makes the result reproducible and testable. Vendor id is a neutral,
stable key.

**Trade-offs:** The tie-break ignores factors like vendor rating, stock or shipping. Those are out of scope.

## D-04: Price snapshot on order items
**Decision:** Each order item stores the vendor, unit price, subtotal, discounts and line total that applied
at the time of the order.

**Why:** This is standard in e-commerce. An order is a historical record, so a later change to an offer must
not rewrite past orders or a vendor's sub-order.

**Trade-offs:** Some data is duplicated by design.

## D-05: Discount engine with rules resolved through the container
**Decision:** We define a `DiscountRuleInterface`. Each rule declares a `key()` and a `scope()` (`Line` or
`Order`) and returns an `AppliedDiscount` (`rule_key`, `label`, `scope`, `amount`).
`DiscountServiceProvider` reads the rule classes from `config('discounts.rules')`, tags them, and injects
them into `DiscountEngine` with `$app->tagged('discount.rules')`.

**Context:** The assignment asks us to bind the discount rules and resolve them dynamically, so new rules
can be added without significantly changing the order logic.

**Options considered:**
- container tagging driven by config
- a hard-coded array of rules in the engine
- rules stored in the database

**Why:** Tagging is Laravel's idiomatic tool for "many implementations of one interface". Adding a rule means
writing one class and adding one config line. The engine and the order code don't change. Returning a
result object, rather than a bare number, lets the UI explain why each discount applied.

**Trade-offs:** Rule parameters live in config, not in an admin-editable database. That is acceptable for
this scope.

## D-06: Two-stage discount stacking model
**Decision:**
1. **Line rules** (quantity threshold, category) compete per line, and the best single discount wins.
2. **Order rules** (loyalty) are calculated on the subtotal after line discounts. Each amount is then
   allocated pro-rata to the lines, and through them to the vendor sub-orders. Leftover cents from rounding
   are handed out by the largest-remainder method, so the shares always add up exactly.

Totals never go below 0. The engine is the only place this policy lives.

**Context:** Several rules can match the same line, and the assignment doesn't say how they combine. Orders
are also split into vendor sub-orders, so a customer-level discount still needs a defined share for each
vendor.

**Real-world precedent:**
- **Shopify** divides discounts into classes: product, order and shipping. By default, discounts don't
  combine, and the customer gets the best eligible one. When combining is enabled, product discounts apply
  first, and order discounts apply to the already-discounted subtotal. Shopify then records each line's
  share of an order discount as `discount_allocations`.
- **Adobe Commerce / Magento** cart price rules have a priority and a "Discard subsequent rules" flag. Stacking
  is something the merchant has to configure explicitly.
- **Pro-rata allocation** to lines is the standard approach because refunds, tax and, in a marketplace,
  vendor payouts all need a per-line figure.

**Options considered** (all using the same cart, shown below):
| Model | Total | Notes |
|---|---|---|
| **Two-stage (chosen)** | **$287.85** | Matches platform behaviour. Clear, explainable lines. |
| Two-stage, line rules summed with a cap | $282.15 | More generous. Needs an extra "cap" setting. |
| Compounding (multiply all rules) | $282.72 | Harder to explain in the UI. Rounding happens at every step. |
| Best single discount overall | $302.25 | A loyal customer gets nothing extra on sale items. |

**Reference cart** (loyal customer; quantity of 10 or more gets 5%, Electronics gets 10%, loyalty gets 5%):
| Line | Vendor | Subtotal | Stage 1 | Loyalty share | Final |
|---|---|---|---|---|---|
| 12 × USB-C cable (Electronics) | A | $120.00 | category −$12.00 → $108.00 | −$5.40 | $102.60 |
| 2 × Headphones (Electronics) | B | $200.00 | category −$20.00 → $180.00 | −$9.00 | $171.00 |
| 3 × Notebook (Stationery) | A | $15.00 | — | −$0.75 | $14.25 |

On the USB-C line, the category discount (−$12) beats the quantity discount (−$6). Loyalty is 5% of
$303.00, which is $15.15. The order total is **$287.85**: Vendor A's sub-order is **$116.85** and Vendor B's
is **$171.00**. This cart is a feature test.

**Trade-offs:** A customer who meets two line rules gets only the larger one. That is deliberate, and it is
the default behaviour on major platforms. Switching to "sum with a cap" would only change the stage-1
selection inside the engine.

## D-07: Loyalty as an `is_loyal` accessor, without authentication
**Decision:** `Customer` has an `is_loyal` Eloquent accessor. It currently returns true when
`orders_count >= config('discounts.loyalty.min_orders')`, which is 3. `LoyaltyCustomerDiscountRule` only
reads `$customer->is_loyal`. The order request carries a `customer_id`, chosen from seeded customers through
a picker (`GET /api/customers`).

**Context:** The assignment requires a `LoyaltyCustomerDiscountRule` but includes no authentication.

**Options considered:**
- a stored `is_loyal` flag
- an accessor based on order history
- a tier or spend-based program

**Why:** Real loyalty programs usually derive status from order history or spend. Putting the definition in
one accessor keeps the rule simple, and means a future change (to spend, a tier, or a stored flag) touches
only the accessor. Neither the rule nor the engine has to change. Authentication is out of scope, so a
customer picker stands in for "the logged-in customer".

**Trade-offs:** Anyone can choose any customer in the demo. That is acceptable without authentication. The
order count is loaded with `withCount` to avoid N+1 queries.

## D-08: Vendor notification jobs dispatched after commit
**Decision:** We dispatch one `NotifyVendorJob` per sub-order, after the order transaction commits. The job
logs a structured `Log::info` to `storage/logs/laravel.log`, retries safely (it is idempotent), and runs on
the `database` queue driver for the demo.

**Why:** If a job were dispatched inside an uncommitted transaction, it could run against rows that are later
rolled back, or rows that aren't visible yet. Dispatching after commit is Laravel's documented fix. The
`database` driver needs no extra infrastructure.

**Trade-offs:** The reviewer has to run `php artisan queue:work` to see the log lines. The README says so.

## D-09: A quote endpoint instead of calculating prices on the frontend
**Decision:** `POST /api/cart/quote` runs the full pricing and discount pipeline without saving anything.
The review screen displays its result.

**Context:** The frontend must show the selected vendor, price and discounts before the order is submitted.

**Why:** There is one source of truth. If the frontend reimplemented pricing, the two versions could
disagree, and the order a customer sees would differ from the one they're charged for.

**Trade-offs:** The review step makes an extra request.

## D-10: Pest, and what the tests cover
**Decision:** Backend tests use Pest, with feature tests for the order endpoint and unit tests for the
rules, the engine, the loyalty accessor and the job. Frontend tests (Vitest and React Testing Library) cover
the cart reducer and the submit flow.

**Why:** Pest is Laravel's default and reads well for reviewers. The required coverage maps one-to-one to the
bonus list: vendor grouping, lowest price, discounts and job dispatching.

## D-11: AI tooling committed with the submission
**Decision:** We commit `.claude/` (the rules, skills, subagents and settings), `.mcp.json` and
`CLAUDE.md`.

**Why:** It shows reviewers how AI assistance was constrained: the coding standards, the definition of done
and the commit discipline.

**Trade-offs:** The repository contains some files that aren't part of the application. They are isolated in
dotfiles.

## D-12: Subagent roster, split by concern
**Decision:** We define nine project subagents in `.claude/agents/`:
- **Builders:** `backend-builder` and `frontend-builder`
- **Spec-first test writer:** `test-author`
- **Runners:** `checks-runner` and `e2e-smoke`
- **Read-only reviewers,** each owning one concern: `money-auditor`, `contract-sync`,
  `conventions-reviewer` and `requirements-auditor`

**Context:** The project's priorities are correctness, then clarity, then tests. The definition of done
needs several check suites plus a browser smoke test. A single context doing everything tends to anchor on
its own assumptions, and it fills up with noisy logs.

**Options considered:**
- one generic reviewer agent
- relying only on the built-in `/code-review`
- reviewers split by concern (chosen)

**Why:**
- **Reviewers split by concern** give each agent a short, checkable list that doesn't overlap with the
  others: money math, contract sync, conventions, requirement traceability. A generic reviewer spreads its
  attention thin. The built-in `/code-review` doesn't know the project rules, such as the reference cart
  or the change discipline in `70-api-contract.md`.
- **`test-author` writes tests from the spec** (`ASSIGNMENT.md`, `50-testing.md`, the reference cart) before
  reading the implementation. Expected values therefore come from the requirements, not from what the code
  happens to compute.
- **Policy questions go back to the main thread.** Subagents can't ask the user, so an agent stops and
  returns a `DECISION NEEDED` block with the options, precedent and a worked example. The user decides, as
  required by `00-mission.md`.
- **Model choice follows the stakes:** opus for the correctness audits and test authoring, sonnet for the
  rule-driven reviews and the smoke test, haiku for the mechanical `checks-runner`. The builders inherit
  the main session's model.
- **Committing stays in the main thread** (`/commit`), so the history stays atomic and reviewed.

**Trade-offs:** Nine small files to maintain. Each agent points to the rule files instead of copying them,
so a rule change needs no agent edits. Delegating has a context cost: an agent knows only its brief. That
is why the builders are reserved for well-scoped tasks.

## D-13: Laravel 13 skeleton, SQLite, and API routing without Sanctum
**Decision:** The backend starts from the default Laravel 13 skeleton (`laravel new --pest
--database=sqlite`), committed unchanged, and then pruned in a separate commit. It uses SQLite and the
`database` queue driver. We register `routes/api.php` in `bootstrap/app.php` by hand instead of running
`php artisan install:api`.

**Context:** Reviewers need to run the app with as little setup as possible. The UI is a separate SPA
(D-01), and the assignment has no authentication.

**Options considered:**
- SQLite and the `database` queue (Laravel's defaults), MySQL or PostgreSQL, Redis for the queue
- `install:api`, or registering the API routes by hand
- keeping the skeleton's Vite, Tailwind and welcome page, or removing them

**Why:**
- SQLite and the `database` queue need no server, so setup is a file and a migration. Laravel ships
  both as defaults, so nothing is unusual.
- `install:api` also installs Sanctum, a token-authentication package we would never call. Registering
  the routes file is the one line of it we need.
- The skeleton's frontend assets would be dead code next to the real SPA. Committing the skeleton
  unchanged first means the history shows exactly what we removed. The skeleton's `CLAUDE.md` and
  `AGENTS.md` only bootstrap Laravel Boost; our agent guidance is the root `CLAUDE.md` (D-11), so they
  were removed too.

**Trade-offs:** SQLite serialises writes, which is irrelevant for a demo. The domain code uses only
standard Eloquent, so switching to MySQL or PostgreSQL is a `.env` change.

## D-14: A cart that repeats a product is rejected with 422
**Decision:** `POST /api/cart/quote` and `POST /api/orders` reject a cart in which a `product_id`
appears more than once, using Laravel's `distinct` validation rule. They don't merge the lines.

**Context:** `20-laravel.md` requires us to either combine duplicates or reject them, and to document
which. The answer changes discounts, because quantity thresholds apply per line.

**Worked example** (the quantity rule gives 5% at 10 or more units):
`items: [{product_id: 3, quantity: 6}, {product_id: 3, quantity: 5}]`
| Policy | Result |
|---|---|
| **Reject (chosen)** | 422, `errors: { "items.1.product_id": ["The items.1.product_id field has a duplicate value."] }` |
| Merge | One line of 11 units, which crosses the threshold and gets 5% off |
| Neither (two lines) | Two lines of 6 and 5 units and no discount: the same goods priced differently depending on how the request was written |

**Real-world precedent:** Shopify's storefront `/cart/add.js` merges a repeated variant into one line,
because it is an *add to cart* call that runs many times. An order-creation API receives the whole cart
at once, so a repeated product is a client error; validating a normalised cart is the usual approach.

**Why:** Our SPA cart is already keyed by product, so a duplicate can only come from a client bug.
Rejecting it surfaces that bug, and it keeps one request mapped to one unambiguous price. Merging would
add a normalisation step whose only job is to hide that bug.

**Trade-offs:** A third-party client has to merge its own lines first. The error message names the
offending index, so the fix is obvious.
