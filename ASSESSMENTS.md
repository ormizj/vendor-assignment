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

**Trade-offs:** There are two dev servers to run; the README covers both. The browser still sees one origin,
because the Vite dev server proxies `/api` to Laravel, so no CORS setup is needed (D-30).

## D-02: Money as integer minor units
**Decision:** All money is stored as integer cents: in the database, in PHP, in JSON and in TypeScript.
Percentages are stored as basis points. Rounding (half up) happens in one helper, `App\Support\Money`:
line discounts are rounded per line, and an order discount is rounded once and then split with
`Money::allocate` (updated with D-22).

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
tie, the offer that reached that price first wins (price-time priority), and only identical times fall back
to the lowest vendor id. All cart products are resolved in one query.

**Changed by D-35:** the tie-break was originally the lowest vendor id alone. D-35 replaced it, because that
rule let vendor 1 win every tie just by matching other vendors' prices.

**Context:** This is requirement 1, "calculate the best price per product". The assignment doesn't say what
happens when two vendors charge the same price.

**Why:** A deterministic tie-break makes the result reproducible and testable, and the quote and the placed
order always pick the same vendor. The reasoning for the tie-break itself is in D-35.

**Price before discounts:** the offer is chosen on its unit price, before any discount, and the discount
engine then runs on the winning offer. That offer is also the cheapest after discounts. Every rule is a
percentage that doesn't depend on the vendor, and at a rate of 100% or less, `Money::percentOf` takes off at
most one more cent for each extra cent of price, so a cheaper line never ends up dearer. For example, take
2 × Headphones with Electronics −10%: Vendor B's 20000 becomes 18000, and Vendor A's 21000 would become 18900.
A vendor-specific rule, such as one vendor's own promotion, would break this. The resolver would then have to
compare the offers after their discounts.

**How the winning offer is read:**
- **Pricing:** `PriceResolver` reads every offer for the cart's products in one `whereIn` query, sorted by the
  `VendorOffer::cheapestFirst` scope. It keeps the first row for each product (`unique('product_id')`).
- **The catalogue:** `Product::bestOffer` is a `hasOne` with the same scope. When Laravel eager-loads a
  has-one, it matches the first related row to each product, so the catalogue keeps the same offer.

One scope therefore defines "best" for the catalogue, the quote and the order (D-32, D-35).
- *Rejected: a window function*, `ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY price,
  price_changed_at, vendor_id)`. SQL would return one row per product, but only as raw SQL that restates the
  sort order outside the scope.
- *Rejected: Eloquent's `ofMany`* (`['price' => 'min', 'price_changed_at' => 'min', …]`). It finds the
  per-product minimum in SQL, but it defines the tie-break a second time, as aggregates, so the two
  definitions could drift apart.
- *Trade-off:* the query reads every offer for the requested products, not one per product. The seed data
  has at most three offers per product. With thousands of vendors per product, the window function would
  be worth the extra SQL.

**Trade-offs:** The tie-break ignores factors like vendor rating, stock or shipping. Those are out of scope.

## D-04: Price snapshot on order items
**Decision:** Each order item stores the vendor, unit price, subtotal, discounts and line total that applied
at the time of the order.

**Why:** This is standard in e-commerce. An order is a historical record, so a later change to an offer must
not rewrite past orders or a vendor's sub-order.
Names are snapshotted too (D-29).

**Trade-offs:** Some data is duplicated by design.

**Totals are stored at every level, too.** `orders` and `sub_orders` store `subtotal`, `discount_total` and
`total`, as each item stores its line amounts. Nothing sums them from the items when they are read.
- **Why:** an order and each vendor's sub-order are documents. A sub-order's `total` is the amount its vendor
  is told about (D-08) and what a payout would be based on. Shopify's order stores `subtotal_price`,
  `total_discounts` and `total_price`. Magento's `sales_order` stores `subtotal`, `discount_amount` and
  `grand_total`.
- **They can't disagree:**
  - `QuotedSubOrder::fromLines` sums its lines, and `Quote::fromSubOrders` sums its sub-orders.
  - `OrderPlacer` copies all three levels in one transaction.
  - `PlaceOrderTest` checks the stored reference-cart totals at all three levels: 28785, then 11685 and
    17100, then each line.
- **Rejected:** summing on read. Every order response and every `NotifyVendorJob` would run a `SUM`, which
  saves three columns per table and nothing else.
- **Trade-off:** each amount is stored at three levels. Nothing edits a placed order, so the copies stay in
  step.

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

**The rates are demo values.** The brief names the kinds of rule but gives no numbers. `config/discounts.php`
sets 5% for 10 or more units of one product, 10% for Electronics, and 5% for a loyal customer, who has 3 or
more prior orders (D-07). They were picked so the seeded catalogue shows every rule and every competition:
- 12 USB-C cables (Electronics) meet both line rules, and the category discount wins, 1200 against 600 (D-06).
- 10 Notebooks (Stationery) meet only the quantity rule: 250 off 5000.
- Dana Loyal, with 3 seeded orders, gets the loyalty discount, and Noah New, with none, doesn't (D-39).

Changing a rate is a one-line config edit. The feature tests price the reference cart with today's values,
so a changed rate shows up as a failing test, not as a silent change to the documented example.

**Trade-offs:** Rule parameters live in config, not in an admin-editable database. That is acceptable for
this scope.

## D-06: Two-stage discount stacking model
**Decision:**
1. **Line rules** (quantity threshold, category) compete per line, and the best single discount wins.
2. **Order rules** (loyalty) are calculated on the subtotal after line discounts. Each amount is then
   allocated pro-rata to the lines, and through them to the vendor sub-orders. Leftover cents from rounding
   are handed out by the largest-remainder method, so the shares always add up exactly.

Totals never go below 0. The engine is the only place this policy lives. Several order rules compete
the same way line rules do: the best one wins (D-22).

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

**Which line gets a leftover cent:** when two lines have the same remainder, the cent goes to the line that
comes earlier in the cart. So the order in which the customer listed the products decides which vendor's
sub-order gets it, for example `Money::allocate(10, [1, 1, 1])` is `[4, 3, 3]`. Across vendors, a feature
test applies a 100¢ loyalty discount to three equal 1000¢ lines, the first two from Vendor A and the third
from Vendor B. The split is `[34, 33, 33]`, so Vendor A's sub-order totals 1933 and Vendor B's 967. With
Vendor B's line listed first, Vendor B takes the 34¢ instead: 966 for B, 1934 for A.
- The quote and the order already keep the cart order, so it needs no extra input.
- Magento's `DeltaPriceRound` (D-24) also settles rounding residue in item order.
- Breaking ties by vendor id instead would always put the extra cent on the same vendor.
- Either way the difference is at most 1¢ per line.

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

**Trade-offs:** Anyone can choose any customer in the demo, and for the same reason anyone can read any
order by its id (`GET /api/orders/{id}`). That is acceptable without authentication. The order count is
loaded with `withCount` to avoid N+1 queries.

## D-08: Vendor notification jobs dispatched after commit
**Decision:** We dispatch one `NotifyVendorJob` per sub-order, after the order transaction commits. The job
logs a structured `Log::info` to `storage/logs/laravel.log`, retries safely (it is idempotent), and runs on
the `database` queue driver for the demo.

**Why:** If a job were dispatched inside an uncommitted transaction, it could run against rows that are later
rolled back, or rows that aren't visible yet. Dispatching after commit is Laravel's documented fix. The
`database` driver needs no extra infrastructure.

**The log line:** `Log::info('Vendor notified of sub-order', …)` carries `order_id`, `sub_order_id`,
`vendor_id`, `vendor_name` (the snapshot, D-29), `item_count` and `total` in cents. `item_count` is the
number of order lines, one per product, not the number of units. In the reference cart, Vendor A's line
reads `"item_count":2,"total":11685` for 12 cables and 3 notebooks. A vendor fulfils products, and the
units are on each line of the sub-order.

**Retries:** `$tries = 3` with `$backoff = [10, 60]` seconds. The job reloads its sub-order and returns if
it is already `notified`, so a retry after success does nothing. Delivery is **at-least-once**: if the worker
dies between the log line and the status update, a retry logs the notification again. That is the same
guarantee as Laravel's queue, SQS and Stripe webhooks, and the side to err on for a notification. A real
integration would send the sub-order id as the receiver's idempotency key (Stripe's `Idempotency-Key`
pattern).

**Options considered for idempotency:**
| Option | What it stops | Verdict |
|---|---|---|
| **A status check in `handle()` (chosen)** | Any run for a sub-order that is already `notified`. That covers a job the queue delivers again because the worker died after the status write but before the job was deleted, and a manual `queue:retry` | The flag is on the row the job reports on, so the two can't disagree (D-23) |
| `ShouldBeUnique` | A second *dispatch* of the job while the first still exists, using a cache lock | `OrderPlacer` already dispatches once per sub-order. The lock doesn't stop the queued job itself from running twice when it is delivered again |
| `WithoutOverlapping` middleware | Two copies *running at the same time* | The same gap: it doesn't stop a run that comes after a successful one |
| No check | Nothing | A job delivered again notifies the vendor twice |

This is the standard answer to at-least-once delivery. Amazon SQS's developer guide, for example, tells
consumers of its standard queues to be idempotent, because a message can arrive more than once.

**When the retries run out:** after the third failure, Laravel moves the job to `failed_jobs` and the
sub-order stays `pending`. That status is the honest record: the vendor was not notified. An operator can
list the failures with `php artisan queue:failed` and rerun them with `php artisan queue:retry`, and the
idempotency check makes a retry safe. The job has no `failed()` hook, because a simulated notification has
no one to alert.

**How "after commit" is enforced:** by `->afterCommit()` on the one dispatch call, in `OrderPlacer`, inside
the transaction. `config/queue.php` keeps `after_commit => false`, and the job doesn't implement
`ShouldQueueAfterCommit`. `40-jobs-queue.md` allows either way. The call site was chosen because the
guarantee is then visible next to the `DB::transaction()` it depends on, and there is only one dispatch site.
`PlaceOrderTransactionTest` fails if it is removed. The alternative, marking the job itself, would also cover
a dispatch site added later; that is the better choice once there is a second one.

**Trade-offs:** The reviewer has to run `php artisan queue:work` to see the log lines. The README says so. A
crash at exactly the wrong moment can log one notification twice.

## D-09: A quote endpoint instead of calculating prices on the frontend
**Decision:** `POST /api/cart/quote` runs the full pricing and discount pipeline without saving anything.
The review screen displays its result, and so does the cart, which asks for a quote after each pause in
editing (D-44).

**Context:** The frontend must show the selected vendor, price and discounts before the order is submitted.

**Why:** There is one source of truth. If the frontend reimplemented pricing, the two versions could
disagree, and the order a customer sees would differ from the one they're charged for.

**Trade-offs:** The review step makes an extra request, and the live cart makes one per pause in editing
(D-44).

## D-10: Pest, and what the tests cover
**Decision:** Backend tests use Pest, with feature tests for the order endpoint and unit tests for the
rules, the engine, the loyalty accessor and the job. Frontend tests (Vitest and React Testing Library) cover
at least the cart reducer and the submit flow, as `50-testing.md` requires; the full list is under
"Frontend, as built" below.

**Why:** Pest is Laravel's default and reads well for reviewers. The required coverage maps one-to-one to the
bonus list: vendor grouping, lowest price, discounts and job dispatching.

**Update:** `tests/Unit` has no app, so a class test that needs config, the container, an accessor or the
database lives in `tests/Feature`. That applies to the loyalty rule, `is_loyal`, the job and the rule
registration. The folder follows the test's needs; see `50-testing.md`.

**Frontend, as built** (Vitest, React Testing Library and jsdom, D-42): the tests mock the API at the
`api/client.ts` boundary and use fixtures captured from the seeded API. They cover:
- the client: error mapping, the `Idempotency-Key` header, unwrapping `data`, and the 30-second limit on
  placing an order (D-49)
- `formatMoney`
- `useRequest`: stale responses and the debounce
- the cart reducer and its saved copy, including each check on a stored cart (D-45)
- the product list
- the live-priced cart, including:
  - "Pricing your cart…" before the first quote, and the last figures kept, marked "Updating prices…",
    while the next one loads (D-44)
  - a 422 next to the right line
  - a deliberately inconsistent quote shown unchanged, to prove the UI never recalculates
  - a discount from a rule the API doesn't have, shown by its label (D-48)
  - line names taken from the quote when the catalogue fails to load
- the customer picker, including a failed load with its retry and an empty list, and the routes (shop,
  not found)
- the review
- the submit flow:
  - disabled while pending
  - errors, and a retry with the same key
  - a failure's message dropped once the customer changes, and not brought back by choosing the first
    customer again (D-47)
  - the customer picker and the cart locked while the order is pending
  - an attempt it couldn't confirm shown in the cart, after leaving mid-request or after a reload, with
    the way back to its retry, until the cart changes, and no such notice after a 422 or for a key that
    couldn't be made
  - a key that can't be made, reported like any other failure
  - a success screen showing the sub-orders
- the order page

The full flow, including the vendor-notification log lines, is checked in a browser with the Playwright MCP
(`80-workflow.md`).

**End to end, as built** (Playwright, D-51): a committed suite in `e2e/` drives the real browser, Vite
proxy, API, database, queue and `laravel.log` on its own stack. It covers each numbered item in
`ASSIGNMENT.md` and each decision that can be observed from outside. For the rest, such as rules resolved
from config, it names the Pest test that covers them. `e2e/README.md` maps every test tag to what it
proves.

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

**Kept from the skeleton:** the `users`, `password_reset_tokens` and `sessions` tables, the `User` model and
the `/up` health route. Also kept, unused by the app: the `inspire` console command, `laravel/tinker` (a
production dependency in the skeleton), the dev packages `laravel/pail` and `pestphp/pest-plugin-drift`, the
`name` and `description` in `composer.json`, and its `setup`, `dev` and `test` scripts. The dev package `laravel/pao` is kept and used: when an AI agent
runs Pest, Pint or PHPStan, it prints a compact JSON summary instead of the full console output. `composer setup` doesn't seed the database, so the
README's steps are the supported setup. They are framework defaults that nothing in the domain calls. `customers` is its own
table, because there is no authentication (D-07). Removing the auth scaffolding would touch framework config
for no gain in a project without login.

**Trade-offs:** SQLite serialises writes, which is irrelevant for a demo. The domain code uses only
standard Eloquent, so switching to MySQL or PostgreSQL is a `.env` change. A reader sees a `users` table
that the domain never uses.

## D-14: A cart that repeats a product is rejected with 422
**Decision:** `POST /api/cart/quote` and `POST /api/orders` reject a cart in which a `product_id`
appears more than once, using Laravel's `distinct` validation rule. They don't merge the lines.

**Context:** `20-laravel.md` requires us to either combine duplicates or reject them, and to document
which. The answer changes discounts, because quantity thresholds apply per line (D-31).

**Worked example** (the quantity rule gives 5% at 10 or more units):
`items: [{product_id: 3, quantity: 6}, {product_id: 3, quantity: 5}]`
| Policy | Result |
|---|---|
| **Reject (chosen)** | 422, `errors: { "items.0.product_id": […], "items.1.product_id": ["The items.1.product_id field has a duplicate value."] }`: `distinct` flags every copy |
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

## D-15: `docs/` holds the architecture narrative; `.claude/rules/` holds the standards
**Decision:** `docs/BACKEND-ARCHITECTURE.md` describes how the backend works end to end: the request
lifecycle, the domain model, each pipeline step, the money arithmetic, the response shape and the test map.
It was written before the domain code and is the blueprint the code follows. The rule files keep the coding
standards, and this file keeps the *why*. The architecture document links to both instead of copying them.

**Context:** Before this document, the design was spread across fourteen ASSESSMENTS entries and nine rule
files. A reviewer had no single place that showed how a cart becomes an order.

**Options considered:**
- one architecture document in `docs/`
- growing `README.md`
- relying on ASSESSMENTS and the rules alone

**Why:** The README is for setup, and ASSESSMENTS records decisions one at a time; neither shows the flow.
A separate document with Mermaid diagrams (which GitHub renders) gives a reviewer the whole picture in one
read. `80-workflow.md` requires it to change in the same commit as the code it describes.

**Trade-offs:** Another file to keep in step. To limit drift, it cites `D-NN` entries and the rule files
instead of restating them.

## D-16: One `apply(DiscountContext)` method on `DiscountRuleInterface`
**Decision:** `DiscountRuleInterface` declares `key()`, `scope()` and
`apply(DiscountContext $context): ?AppliedDiscount`. `DiscountContext` is a readonly DTO holding the
`Customer`, the `base` amount in cents, and `?PricedLine $line`. The line is set for `Line` rules and is
`null` for `Order` rules. Every rule, including the two the assignment names (`CategoryDiscountRule`,
`LoyaltyCustomerDiscountRule`), implements the interface directly.

**Context:** Line rules need a cart line. Order rules need the subtotal after stage 1. The assignment asks
for a single `DiscountRuleInterface`.

**Options considered:**
| Option | Shape | Verdict |
|---|---|---|
| **One `apply(DiscountContext)` (chosen)** | One interface, one method; the engine fills the context per stage | Matches the assignment literally; one contract for the engine to iterate over |
| Two sub-interfaces | `LineDiscountRule::apply(PricedLine, Customer)` and `OrderDiscountRule::apply(int, Customer)`, both extending a bare `DiscountRuleInterface` | Stricter types, but `scope()` becomes redundant, the engine needs `instanceof`, and the interface the assignment names no longer has the method that matters |

**Why:** One method keeps the contract the assignment asks for, and the engine treats all rules the same.
The context object can gain fields (a clock, say) without changing any rule's signature.

**Trade-offs:** A `Line` rule has to handle `$context->line === null`. It returns `null` in that case,
which the engine never triggers, because it builds line contexts only for `Line` rules.

## D-17: Prices are recalculated when the order is placed
**Decision:** `POST /api/orders` always runs the full pipeline against the offers as they are at that
moment. The client sends only `customer_id` and `items`, plus an optional `Idempotency-Key` header (D-38). The API
never accepts prices or an expected total. A repeat with the same key returns the order the key already placed;
it isn't re-priced.

**Context:** The review screen shows a quote. An offer could change between the quote and the submit.

**Worked example** (the reference cart): the quote is 28785. Vendor B then raises Headphones from 10000 to
10500. The Headphones line becomes 21000 − 2100 = 18900, the post-stage-1 subtotal 31200, loyalty 1560:
| Policy | Result |
|---|---|
| **Recompute (chosen)** | 201, total **29640**; the order response shows the real numbers |
| `expected_total` guard | The client sends 28785; the API answers 409 "prices changed" and the SPA quotes again |

**Since D-35:** Vendor A has offered Headphones at 10500 since before Vendor B's raise, so the raise creates a
tie that Vendor A wins. The Headphones line moves to Vendor A, the order has one sub-order instead of two, and
the total is still 29640.

**Real-world precedent:** Shopify recalculates the cart when checkout completes. Marketplaces such as Amazon
show a "price changed" notice in the cart rather than blocking the order at submission.

**Why:** Nothing in this API can change an offer, so a drift guard would protect against a case that can't
happen in the demo, at the cost of a contract field, an error path and tests. Recalculating keeps the
server the only source of prices (D-09).

**Trade-offs:** In a system where offers did change, a customer could be charged a different total from the
one they reviewed. The upgrade path is the `expected_total` guard above. It would be a contract change
(`70-api-contract.md`) and wouldn't touch the pipeline.

## D-18: Loyalty counts only orders placed before this one
**Decision:** `Customer::is_loyal` is evaluated on the customer as loaded before the order transaction
(`withCount('orders')`). The order being placed doesn't count towards its own loyalty discount.

**Worked example** (loyalty at 3 orders, 5%; a cart worth 30300 after line discounts):
| Past orders | Chosen policy | Counting the current order |
|---|---|---|
| 2 | not loyal, total **30300** | loyal, total 28785 |
| 3 | loyal, total **28785** | loyal, total 28785 |

**Real-world precedent:** Points and tier programs (for example Smile.io and Shopify's VIP tiers) grant
status from completed purchases; the purchase that crosses a threshold earns the status for *next* time.

**Why:** The status is a fact about the customer at checkout, so the quote and the order always agree. The
alternative would make the accessor reason about an order that doesn't exist yet, and the quote would have
to pretend it does.

**Trade-offs:** A customer's third order isn't discounted; the fourth is. The threshold in config reads as
"after 3 orders". For the same reason, quote and order responses don't expose `is_loyal`: it can change
once the order is placed, so the applied discounts are the record. The customer picker gets it from
`GET /api/customers`.

## D-19: Categories as a table, discounts keyed by slug, and ties between rules
**Decision:**
- Categories are a `categories` table (`id`, `name`, unique `slug`), and products have a `category_id`
  foreign key. `config('discounts.category')` maps a category **slug** to basis points.
- When two line rules give the same amount on a line, the rule listed earlier in
  `config('discounts.rules')` wins.

**Options considered:**
- a `category` string column on `products`
- a PHP enum
- a table (chosen)

**Why:**
- A table is the normalised, standard model: the category name is shown in the UI, and products are
  grouped by it. Keying the config by slug keeps it readable (`'electronics' => 1000`) and stable across
  databases, where ids are not.
- The engine needs a deterministic winner for equal amounts, so a test can pin down the label the customer
  sees. Config order is already the list a developer edits, so it doubles as the priority, like Magento's
  rule priority.

**Trade-offs:** Renaming a slug means updating the config. The tie-break only decides which label is shown;
the amount is the same either way.

## D-20: Pipeline layering: Actions orchestrate, Services do one step, grouping has its own class
**Decision:**
- **Two actions** (`app/Actions`):
  - `QuoteCart`: price → discount → group → `Quote`
  - `PlaceOrder`: `QuoteCart` → persist → eager-load. Since D-38 it also takes the optional
    Idempotency-Key, rejects a key reused with another cart (422), and returns a `PlacedOrder` (the order and
    whether it was a replay).
- **One service per pipeline step** (`app/Services`): `PriceResolver`, `VendorGrouper` and `OrderPlacer`.
  The discount step is `DiscountEngine` in `app/Discounts`.
- **Each controller that runs the pipeline calls exactly one action.** A read-only endpoint with nothing to
  orchestrate (the product list, the customer list, one order by id) calls one named model scope that holds
  its eager loads instead (`forCatalogue`, `forPicker`, `withDetails`), as `20-laravel.md` allows. An action
  that only forwarded a query would be a layer with no job.
- **Vendor grouping** is `VendorGrouper::group(list<QuotedLine>): list<QuotedSubOrder>`, sorted by vendor
  id. The DTOs' named constructors sum the totals.

**Context:** The first draft had the discount engine build the vendor groups, and the controller call two
classes. Assignment Task 2 ("group products by vendor") is a graded item, but it was hidden inside the
discount code. The thin-controller rule (`20-laravel.md`) also asks for one call per controller.

**Options considered:**
- grouping inside `DiscountEngine`
- grouping in a named constructor on the `Quote` DTO
- a dedicated step (chosen)

**Why:** A reviewer looking for "grouping" finds a class with that name and a test of its own
(`VendorGrouperTest`). The engine stays about discounts only. Actions versus services is the usual Laravel
split: an action is a use case a controller calls, and a service is a reusable step.

**Trade-offs:** One more small class. Sorting by vendor id makes the output deterministic for tests and the
UI.

## D-21: Line quantity is capped at 9999
**Decision:** `items.*.quantity` is validated as `bail|required|integer:strict|min:1|max:9999`. It was `integer` until
D-37 made every id and quantity a strict JSON integer, and `bail` came with D-37 too, so a bad quantity gets
one message.

**Context:** Without a cap, an absurd quantity overflows 64-bit integer cents. For example, 10¹⁶ units ×
1000 cents is 10¹⁹, above `PHP_INT_MAX` (about 9.2 × 10¹⁸). PHP then turns the number into a float, and the
strict `int` types throw a `TypeError`, which is a 500 instead of a 422.

**Worked example:** `{"product_id": 3, "quantity": 10000}` returns 422 with
`"items.0.quantity": ["The items.0.quantity field must not be greater than 9999."]`.

**Correction (D-28):** this entry first claimed the cap alone keeps all money maths inside 64-bit integers.
It doesn't: `Money::allocate` multiplies the order discount by a line's value, which grows with the square
of the cart value. 9999 units at $20,000 for a loyal customer reached about 1.8 × 10¹⁹ and returned a 500.
The real bound is the order subtotal cap in D-28. The quantity cap stays, as an input-sanity limit.

**Options considered:** 999 (consumer-shop style), 9999 (chosen), 100000 (B2B bulk), no cap.

**Why:** Storefronts commonly cap a line at 999 or 9999. 9999 leaves room for bulk quantity tiers.

**Trade-offs:** A genuine order of 10000 units or more has to be split across orders. That is acceptable
for this domain.

## D-22: Order-scope rules compete; the best one wins
**Decision:** In stage 2, every `Order` rule is evaluated on the same post-stage-1 subtotal. Only the
**largest** amount applies, and an equal amount goes to the rule listed earlier in config. That amount is
then allocated pro-rata (D-06). Today loyalty is the only order rule, so this decides how a second one
(such as the weekend rule in the architecture document) would behave.

**Worked example** (reference cart, 30300 after stage 1; loyalty 5%; a hypothetical weekend rule of 2%):
| Policy | Order discount | Total |
|---|---|---|
| **Compete (chosen)** | max(1515, 606) = 1515 | **28785** |
| Sequential in config order | 1515, then 2% of 28785 = 576, so 2091 | 28209 |
| Additive on the same base | 1515 + 606 = 2121 | 28179 |

**Real-world precedent:** As in D-06, the default on major platforms is that discounts of the same class
don't combine unless a merchant explicitly configures it. Shopify's discount combinations are opt-in per
discount, and Magento uses rule priority with "Discard subsequent rules".

**Why:** The same policy at both stages ("best in class wins") is easy to explain in the UI, independent
of order, and needs no cap. Because a single amount, capped at the subtotal, is allocated by the remaining
line values, no line can go below 0.

**Trade-offs:** A loyal customer gets no extra benefit from a second order promotion. Changing that would
only touch stage 2 of `DiscountEngine`.

## D-23: Minimal schema: no order status, no customer email, one notification flag
**Decision:**
- `orders` has **no `status` column**. The API's `placed_at` is the order's `created_at`.
- `customers` has only `id` and `name`.
- `sub_orders.status` (`SubOrderStatus`: `pending` or `notified`) is the **only** record that the vendor
  was notified. There is no separate `notified_at`; `updated_at` records when.

**Context:** The requirements audit flagged these as untraced to `ASSIGNMENT.md` (00-mission.md: build
nothing that doesn't trace), or as recording the same fact twice.

**Why:**
- With no payment or fulfilment in scope, an order status would have one value forever.
- Nothing reads an email.
- One flag means the job's idempotency check can never disagree with another column.

**Timestamps:** only the tables whose rows change or are placed keep `created_at` and `updated_at`:
`orders` (`placed_at`), `sub_orders` (when the vendor was notified) and the skeleton's `users`. The
catalogue (`vendors`, `categories`, `products`), `vendor_offers` (it has its own `price_changed_at`, D-35),
`order_items` and `order_item_discounts` (written once, with their order) use `#[WithoutTimestamps]`, as
`customers` does.

**Trade-offs:** Adding a lifecycle later, such as payment or shipping, adds an `OrderStatus` enum and a
column. That is a migration and a cast, with no pipeline change.

**Since D-38:** `orders` has two more nullable columns, `idempotency_key` (unique) and
`idempotency_fingerprint`. They record how the order was requested, not a lifecycle, so there is still no
status column.

## D-24: Discounts round to the nearest cent, half up, with no minimum
**Decision:** `Money::percentOf` rounds to the nearest cent, and an exact half cent rounds up
(`intdiv(cents × bp + 5000, 10000)`). A line discount is rounded once per line, on quantity × unit price.
An order discount is rounded once on the order and then split exactly with `Money::allocate` (D-06). There
is **no minimum discount** and no rounding up: a discount worth less than half a cent rounds to 0 (D-25
says how that is shown).

**Context:** Raised by the user while reviewing the engine: should a 5% discount on a 9¢ item, 0.45¢, round
down to 0, or should a discount never round down and be at least 1¢? The customer pays 9¢ instead of the
exact 8.55¢, because a fraction of a cent can't be charged.

**Worked example** (5% = 500 bp):
| Line | Exact | **Nearest, half up (chosen)** | Always up / 1¢ minimum | Always down |
|---|---|---|---|---|
| 1¢ | 0.05¢ | **0¢** | 1¢: the item is free | 0¢ |
| 9¢ | 0.45¢ | **0¢** | 1¢ (11% off) | 0¢ |
| 10¢ | 0.5¢ | **1¢** | 1¢ | 0¢ |
| $10.01 | 50.05¢ | **50¢** | 51¢ | 50¢ |
| $120.00 | 600¢ | **600¢** | 600¢ | 600¢ |

The reference cart is the same under every option (all its discounts are whole cents): **28785**.

**Real-world precedent** (read from source where available, December 2026):
- **Magento 2:** `ByPercent` computes `(qty × price − prior discount) × percent` per line and rounds it with
  PHP `round(x, 2)`, which rounds half away from zero (`PriceCurrency::round`). `DeltaPriceRound` carries
  each item's rounding residue into the next item, so the items add up to the rounded total.
- **WooCommerce:** `WC_Discounts::apply_coupon_percent` floors each item's discount, rounds the cart-level
  discount once (`wc_round_discount`, mode `WC_DISCOUNT_ROUNDING_MODE`), then hands out the missing cents
  one at a time until the items match that total.
- **Shopify:** since a 2026 change, percentage discounts are calculated per unit. Staff examples show the
  discount rounded down to the cent (4.699 → 4.69); the rule itself is not documented.
- **commercetools:** the rounding mode is configurable per project and cart: half-even (default), half up
  or half down.
- None of these rounds a discount up, and none has a minimum discount.

**Why:** Nearest-cent rounding is never more than half a cent from the advertised rate, and the exact-half
case favours the customer. It is PHP's `round()` default and Magento's discount rounding, so a reviewer
reads it without explanation. Rounding once per line (not per unit) is the more accurate choice: Shopify's
per-unit change produced visible 1¢ differences for merchants.

**Rejected:**
- *Always round up, or a 1¢ minimum:* every discount exceeds its advertised rate, and on small amounts by a
  lot (5% makes a 1¢ item free). No platform does it.
- *Always round down* (Shopify per unit, WooCommerce per item before reconciliation): it consistently gives
  the customer up to 1¢ less than advertised.
- *Half-even (banker's rounding)*, commercetools' default: it removes the cumulative bias of half up over
  many B2B lines, but exact halves are rare at retail scale and half up is what shoppers and PHP expect.
  Switching would change only `Money::percentOf`.
- *Per-unit rounding:* more rounding steps per line, and line totals that drift by a cent.

## D-25: Discounts are capped before they compete, and a 0¢ discount is not recorded
**Decision:** In both stages of `DiscountEngine`, each rule's amount is first capped at its base (the line
subtotal in stage 1, the post-stage-1 order subtotal in stage 2). The capped amounts then compete: the
largest wins, and an equal amount goes to the rule listed earlier in config (D-19, D-22). A result of 0¢
(a rule that applies but rounds to nothing, D-24) is not a discount: it is not recorded and can't win a tie.

**Context:** Two edge cases the blueprint did not cover, decided with the user:
1. Two line rules both larger than the line: which one's label is shown?
2. A line discount that rounds to 0¢: is a "−5%: $0.00" row shown?

**Worked examples:**
| Case | Capped, then compared (chosen) | Compared, then capped |
|---|---|---|
| 1000¢ line; rule A (first in config) 1200¢, rule B 1500¢ | both 1000¢, a tie: **A** wins, 1000¢ | B wins (1500 > 1200), recorded as 1000¢ |

| Case | Not recorded (chosen) | Recorded |
|---|---|---|
| 9¢ Electronics line at 5% (0.45¢ → 0¢) | no discount row; the line totals 9¢ | "Electronics −5%: $0.00"; the line totals 9¢ |

The customer pays the same in every column; only the label shown, and whether a 0-amount row is stored,
changes.

**Real-world precedent:** Magento produces a 0 discount without special handling, and WooCommerce keeps
the 0 internally but shows the coupon only at cart level, so neither shows a "$0.00" item row. The engine
already left out 0¢ shares of an order discount (§5.3). No platform we read has line rules competing on
the same line, so case 1 follows our own priority rule: compare what the customer actually saves, and let
config order decide equal savings.

**Rejected:** *Compared, then capped:* it shows the label of a rule whose extra value the customer never
receives, and it overrides config priority on equal savings. *Recording 0¢ rows:* it adds noise to the
order and the UI with no effect on any total.

**Trade-offs:** Today's rules are percentages of at most 100%, so the cap never changes the winner. The
rule matters for a future fixed-amount rule, and a test fixes the behaviour now.

## D-26: "Has an offer" is its own validation rule, not a second `exists`
**Decision:** `CartRequest` checks that a product can be priced with a small `App\Rules\HasAvailableOffer`
rule ("The product has no available offer."), after `exists:products,id`. The blueprint's first draft
used `Rule::exists('vendor_offers', 'product_id')` with a custom message.

**Context:** Laravel keys custom messages by attribute and rule name (`items.*.product_id.exists`). With two
`exists` rules on the same field, one message serves both, so an unknown product id would wrongly say
"has no available offer" instead of "The selected items.0.product_id is invalid."

**Worked example:**
| Input | Two `exists` rules + custom message | `HasAvailableOffer` (chosen) |
|---|---|---|
| `product_id: 999` (unknown) | "The product has no available offer." ✗ | "The selected items.0.product_id is invalid." |
| a product with no offers | "The product has no available offer." | "The product has no available offer." |

**Why:** Laravel's documented way to give one check its own message is a rule object. The class name also
says what it checks, and `PriceResolver` uses the same message constant if an offer disappears between
validation and pricing.

**Trade-offs:** One more small class. It runs one `exists` query per line, like the `exists` rule it
replaces.

## D-27: An unknown order id answers "Order not found." and never names the model
**Decision:** `GET /api/orders/{id}` answers an unknown numeric id with 404 and
`{"message": "Order not found."}`. `bootstrap/app.php` renders a `NotFoundHttpException` that wraps a
`ModelNotFoundException` on `api/*` as `"<Model> not found."` (`class_basename`). The route only matches
ids of 1 to 18 digits (`where('order', '[0-9]{1,18}')`), so `/api/orders/abc` gets Laravel's route-not-found
404, also as JSON.

**Why 18 digits:** every 18-digit number fits in a 64-bit integer (`PHP_INT_MAX` has 19 digits). The first
version used `whereNumber`, which matches any run of digits, so `/api/orders/99999999999999999999` reached
`OrderController::show(int $order)`, failed the `int` type with a `TypeError` and returned a 500 (with a stack
trace in local debug mode). A later audit found it. Now such an id is a route 404, and `ShowOrderTest` pins
it. Order ids come from an auto-increment, so 18 digits will never run out.

**Context:** Laravel's default message is `No query results for model [App\Models\Order] 999`, even with
`APP_DEBUG=false`. That leaks the namespace and class layout to any client, and it is not text an SPA can
show to a user.

**Worked example:**
| Request | Laravel default | Chosen |
|---|---|---|
| `GET /api/orders/999` | 404 `No query results for model [App\Models\Order] 999` | 404 `Order not found.` |
| `GET /api/orders/abc` | 404 `The route api/orders/abc could not be found.` | unchanged |

**Why:** OWASP's error-handling guidance is to return generic messages and never expose internal
structure. GitHub's and Stripe's APIs answer a missing resource with a short "Not Found" / "No such …"
message in the same JSON error shape. One renderer covers any future `findOrFail` on an API route.

**Rejected:** catching the exception in the controller (repeated per endpoint), or custom route-model
binding (it moved the lookup away from the eager-loading scope the controller uses).

**Trade-offs:** The message is derived from the model's class name, so a model named for internals would
leak its short name. Today only `Order` is looked up by id.

## D-28: An order's subtotal is capped at $999,999.99
**Decision:** `QuoteCart` rejects a cart whose subtotal, before discounts, is over 99,999,999¢ ($999,999.99)
with 422 on `items`: "The order subtotal must not exceed $999,999.99." The check runs after pricing and
before the discount engine, so the quote and the order endpoints both enforce it.

**Context:** The requirements audit found that D-21's overflow guarantee was wrong. `Money::allocate`
computes `amount × weight`, the order discount times a line's value. Prices are catalogue data with no upper
bound, so the 9999 quantity cap does not bound that product.

**Worked example:**
| Cart (loyal customer) | Before | After |
|---|---|---|
| 9999 × $20,000: subtotal $199,980,000; after the 5% quantity discount, the loyalty split computes 949,905,000 × 18,998,100,000 ≈ 1.8 × 10¹⁹ > `PHP_INT_MAX` | 500 (`intdiv` gets a float) | 422 on `items` |
| 1 × $1,000,000.00: one cent over the cap | 200 | 422 on `items` |
| 9 × $111,111.11 = $999,999.99, exactly the cap | 200 | 200: loyalty 5,000,000¢, total 94,999,999¢ |
| the reference cart, $335.00 | 200 | 200, unchanged |

At the cap the largest product inside `Money` is below 10⁸ × 10⁸ = 10¹⁶, about 1/900 of `PHP_INT_MAX`.

**Precedent:** Stripe's maximum charge is $999,999.99 for USD (an 8-digit amount in cents); Adyen and PayPal
set similar per-transaction limits. An order that a processor could never charge has no reason to exist.

**Rejected:**
- *Arbitrary-precision arithmetic* (PHP 8.4's `BcMath\Number` in `Money::allocate`): it moves the bound
  rather than removing it, because the subtotal itself and the `unsignedBigInteger` columns are still
  64-bit, and it adds an extension requirement.
- *Correcting the docs only*: it leaves a reachable 500.

**Trade-offs:** A genuine order above $999,999.99 has to be split, as it would at Stripe. The message names
the subtotal, because the cap applies before discounts. The cap bounds the discount maths, not the pricing
step itself: `unit price × quantity` is computed before the cap is checked, so it relies on catalogue
prices below about $9.2 trillion per unit (`PHP_INT_MAX` ÷ 9999 cents). No endpoint writes offers.

## D-29: Product, category and vendor names are snapshotted on the order
**Decision:** `order_items` stores `product_name`, `category_slug` and `category_name`, and `sub_orders`
stores `vendor_name`, all written by `OrderPlacer` from the quote. The order resources read these columns,
not the live relations. The ids (`product_id`, `vendor_id`) still reference the catalogue rows.

**Context:** The requirements audit and the money audit both noted that every amount and discount label was
stored, while the names were read live. A placed order could then contradict itself.

**Worked example:** order 4 holds 12 × USB-C cable (Electronics) with an "Electronics −10%" discount. The
product is later renamed "USB-C cable 2m" and moved to Stationery, and Vendor A becomes "Vendor A Ltd".
| Order 4 shows | Live names (before) | Snapshots (chosen) |
|---|---|---|
| item | USB-C cable 2m · Stationery | USB-C cable · Electronics |
| discount | Electronics −10% (stored) | Electronics −10% |
| vendor | Vendor A Ltd | Vendor A |
With live names, the item says Stationery next to an Electronics discount.

**Precedent:** Shopify's order line items store `name`, `title` and `vendor` as they were at checkout;
Magento's `sales_order_item` stores `name` and `sku`; WooCommerce stores `order_item_name`. An order, an
invoice and a vendor's notification are documents and must read the same later.

**Rejected:** *Live names*: a simpler schema, but an old order can contradict its own discount label, and a
vendor rename rewrites every past sub-order.

**Trade-offs:** Four more string columns, duplicated by design like the prices (D-04). The order endpoints
now load fewer relations (no `vendor`, `product` or `category`), and `NotifyVendorJob` logs the snapshot
vendor name.

**Not snapshotted: the customer.** `customer.name` on an order is read live through `customer_id`. The
customer is who placed the order, not part of what was sold, and Shopify's `order.customer` is likewise a
reference to the live customer record. (Shopify does snapshot the billing and shipping addresses; this
assignment has none.) Renaming a customer therefore shows the new name on their past orders.

## D-30: The SPA reaches the API through the Vite dev proxy, not CORS
**Decision:** `frontend/vite.config.ts` proxies `/api` to `http://127.0.0.1:8000`, the address
`php artisan serve` listens on (naming the address avoids `localhost` resolving to IPv6 `::1`, where
nothing listens). `api/client.ts` calls
relative paths such as `/api/cart/quote`, so there is no API base-URL variable. The backend keeps
Laravel's default CORS settings and publishes no `config/cors.php`.

**Context:** The SPA (`localhost:5173`) and the API (`localhost:8000`) are different origins (D-01). The
requirements audit found D-01 saying "CORS has to be configured. The README covers both", while nothing was
configured and the README never mentioned it. It worked only because of the framework's permissive default.

**Worked example:**
| | Vite proxy (chosen) | Laravel CORS | Strict `config/cors.php` |
|---|---|---|---|
| The browser calls | `localhost:5173/api/orders` (same origin) | `localhost:8000/api/orders` | `localhost:8000/api/orders` |
| Preflight `OPTIONS` before each POST | none | one per JSON POST | one per JSON POST |
| Setup for a reviewer | none | `VITE_API_URL` | `VITE_API_URL` and `FRONTEND_URL` |
| Production | a reverse proxy, the same shape | an origin list to keep up to date | an origin list to keep up to date |

**Precedent:** Vite's documented `server.proxy` (and Create React App's `proxy` before it) exists for this
case: developing against an API on another port as if it were the same origin. In production, serving the
SPA and `/api` from one origin through a reverse proxy is the common setup.

**Rejected:** making CORS the mechanism, with `VITE_API_URL` and cross-origin calls from the SPA; and a strict
`cors.php`, which is one more file and env variable for no gain while the SPA never crosses origins.

**Note:** Laravel's default CORS settings still apply (`api/*`, any origin, no credentials), so another site
*can* call this API from a browser. Nothing depends on that, and it exposes nothing extra: the API has no
authentication or cookies, and `curl` can call it anyway. A deployment with authentication would publish a
strict `cors.php` listing its own origin.

**Trade-offs:** The frontend only works through the Vite dev server or a proxy in front of it. Opening the
built `dist/` from the file system would not reach the API. `curl` and other tools call `:8000` directly, as
in the README.

**Update (D-51):** the proxy target can be overridden with `API_PROXY_TARGET`, which the end-to-end suite
uses to point its own dev server at its own API on `:8100`. The variable is read by `vite.config.ts` in Node.
It is not a `VITE_` variable, so it never reaches the browser bundle. The SPA still calls only its own
origin, and the default is still `http://127.0.0.1:8000`.

## D-31: A quantity threshold counts one line's units, and the highest tier met applies
**Decision:** `QuantityThresholdDiscountRule` looks only at the quantity on one cart line, which is one
product from its cheapest vendor. `config('discounts.quantity.tiers')` maps a minimum quantity to basis
points (today `[10 => 500]`). The highest tier the line reaches sets one percentage for the whole line
subtotal. Units of different products are never added together, and the tiers are not graduated. The result
then competes with the category rule like any line rule (D-06).

**Context:** The assignment asks for discounts based on "quantity-based thresholds" and says nothing more.
That leaves three questions: the quantity of what (one line, or the whole cart), how several thresholds
combine, and what a threshold gives (a percentage, or a new unit price).

**Worked example** (seed prices: Notebook 500¢ and Ballpoint pens (10-pack) 400¢, both Stationery; a unit is
one catalogue item, so a pack counts once; 10 or more units get 5%):
| Policy | 6 × Notebook + 5 × Pens: 11 units, 5000¢ | Total |
|---|---|---|
| **Per line (chosen)** | neither line reaches 10 units | **5000** |
| Per cart | 11 units ≥ 10, so 5% of 5000 | 4750 |

With two tiers (10 or more units 5%, 50 or more 10%) on one line of 60 units at 1000¢ (60000¢):
| Policy | Discount | Total |
|---|---|---|
| **Highest tier met (chosen)** | 10% of 60000 = 6000 | **54000** |
| Graduated, like tax brackets | units 10–49 at 5% (2000) + units 50–60 at 10% (1100) = 3100 | 56900 |

**Real-world precedent:**
- **Adobe Commerce / Magento tier prices** are set per product. The highest tier the item's quantity
  reaches applies: in the documentation's example, 5 to 9 units get the quantity-5 price and the quantity-10
  price takes over from the 10th unit. A tier can be a fixed unit price or a percentage off.
- **Shopify B2B volume pricing** sets price breaks per variant, and quantities don't pool. To get a hat's
  20-unit price, a buyer needs 20 blue hats, not a mix of blue and grey.
- **Stripe Billing** names both ways of reading tiers: `tiers_mode=volume` prices every unit at the tier the
  total quantity reaches (our choice), and `graduated` prices each unit at the tier it falls in.

**Why:**
- Per line is how both commerce platforms model volume pricing, and it fits D-14: a product appears on one
  line, so a line's quantity is "how many of this product". A cart-wide count would reward unrelated goods:
  9 notebooks and 1 cable would earn a bulk discount.
- Highest tier met gives one percentage per line, which one label explains ("10+ units −5%").
- A percentage, rather than a replacement unit price, works whichever vendor wins the line, and lets the
  quantity rule compete with the category rule on the same terms.

**Trade-offs:** A customer who buys 6 notebooks and 5 pens gets no bulk discount. A cart-wide quantity rule
would be one `Order`-scope rule plus the cart's lines in `DiscountContext` (a new field, D-16), which the
engine would fill when it builds the order context; the stacking policy would not change. A graduated scheme would change only this rule.

## D-32: The catalogue shows each product's winning offer, not every offer
**Decision:** `GET /api/products` returns each product with `best_offer: {vendor {id, name}, unit_price}`,
read from the same `VendorOffer::cheapestFirst` scope that `PriceResolver` uses (D-03, D-35). The catalogue
price is therefore the price an order is charged. The other vendors' offers are not listed. A product with
no offers is listed with `best_offer: null`, and the SPA can't add it to the cart. The list is not
paginated.

**Context:** A product can have offers from several vendors. Frontend requirement 3 asks the SPA to
"display the selected vendor/price". The API could send the selected offer, or all of them.

**Worked example** (seed data):
| Product | Offers | `best_offer` |
|---|---|---|
| Headphones | A 10500, B 10000 | Vendor B, 10000 |
| Notebook | A 500, C 500 | Vendor A, 500 (a tie: A set 500 first, D-35) |
| Wall clock | none | `null` |

**Real-world precedent:** Amazon's product page features one offer, the Featured Offer (formerly the Buy
Box). Offers that don't win go in a separate "Other sellers on Amazon" box.

**Why:**
- The selected offer is what the brief asks the UI to show. It comes from the same scope as the order, so
  the two can't disagree.
- Sending every offer invites the client to pick the cheapest one itself, which is exactly the
  calculation that has to stay on the server (`00-mission.md`, D-09).
- Listing a product that has no offers, with `null`, keeps the 422 path ("The product has no available
  offer.") visible in the demo instead of hiding the product.

**Rejected:** `offers[]` with an `is_best` flag; hiding products that have no offers; paginating a catalogue
of eight products.

**Trade-offs:** The customer can't compare vendors in the UI. Adding `offers[]` later is an additive,
non-breaking change to the contract, and pagination is a `paginate()` call in `ProductController`.

## D-33: The quote and the order share one shape, and the server sends the discount summary
**Decision:**
- A quote and a placed order use the same keys for the totals, the discounts, the sub-orders and the
  items (`70-api-contract.md`). A placed order adds `id`, `placed_at`, `sub_orders[].id` and
  `sub_orders[].status`. A quote **leaves those keys out**; it doesn't send them as `null`. In
  TypeScript, `Order extends Quote`.
- `GET /api/orders/{id}` returns the same shape as the `201` from `POST /api/orders`, so the order screen
  (Frontend 6) still works after a reload or from a shared link, not only straight after submitting.
- Both carry a top-level `discounts[]`: the applied discounts grouped by `rule_key` and `label`, with the
  amounts summed on the server, in the order each first appears (sub-orders by vendor id, then each line's
  discounts in cart order).
  The quote builds it from the engine's results and the order from the stored item discounts, with the
  same `DiscountSummary` class.

**Context:** The review screen shows a quote and the confirmation screen shows the order (D-09). Both also
need a short list of what the customer saved, and the frontend never does arithmetic on money
(`00-mission.md`).

**Worked example** (the reference cart):
| Summary row | From the items | Amount |
|---|---|---|
| `category`, "Electronics −10%" | 1200 (USB-C) + 2000 (Headphones) | 3200 |
| `loyalty`, "Loyal customer −5%" | 540 + 75 + 900 | 1515 |

Grouping by label as well as by rule key keeps two categories, say "Electronics −10%" and "Books −7.5%",
as separate rows.

**Real-world precedent:**
- A Shopify order lists `discount_applications` at the order level, and each line item's
  `discount_allocations` records its share of one of them. Our summary and per-item discounts are the
  same two levels.
- Stripe's invoice previews have the full invoice shape. The legacy upcoming-invoice endpoint returned one
  with no `id`, because nothing had been created. Its replacement, `create_preview`, gives the preview an
  `upcoming_in…` id because Stripe stores it for 72 hours. Our quote stores nothing, so it has no id to
  give.

**Why:** One shape means one set of components for both screens, and a parity test can compare a quote
with the order placed from the same cart, key for key (`QuoteCartTest`). Leaving keys out, rather than
sending `null`, makes the type say exactly what each response has: a quote never has an id, so no client
code has to check for one.

**Rejected:**
- A separate quote shape: two sets of components that could drift apart.
- `null` for the order-only keys: every client would have to handle a null id that can never be set.
- A summary summed on the client: arithmetic on money in the frontend.

**Trade-offs:** The summary repeats what the items already say. That is deliberate, as in Shopify's two
levels, and the server derives both from the same discounts.

## D-34: A cart has at most 500 lines
**Decision:** `CartRequest` validates `items` with `max:500` (`CartRequest::MAX_LINES`). The full rule is now
`bail|required|array|list|min:1|max:500`: `list` came with D-37 and `bail` after it.
A longer cart gets 422 on `items`: "The items field must not have more than 500 items."

**Context:** A backend audit found that D-21 caps the quantity on a line but nothing capped the number of
lines. Two costs follow from an unbounded list:
- **Validation time grows with the cart.** Each line runs its own `exists` and `HasAvailableOffer` queries,
  and Laravel's `distinct` compares every line with every other. Measured on this code, with an in-memory
  database:

  | Lines | Request body | Validation time |
  |---|---|---|
  | 500 | 15 KB | 0.07 s |
  | 2,000 | 63 KB | 0.28 s |
  | 10,000 | 321 KB | 2.05 s |
- **One query has to hold every line.** `PriceResolver` reads all offers with one `whereIn`, one bound
  parameter per line. Every line must name a real, distinct product, so today's catalogue of 8 products
  can't reach it. But against a catalogue of more than 32,766 products, a cart naming them all would exceed
  SQLite's limit on bound parameters (MySQL's is 65,535) and return a 500 instead of a 422.

**Real-world precedent:**
- Shopify's cart allows at most 500 line items.
- commercetools sets no hard cap, but its large-cart guidance says to monitor carts of more than 500 line
  items for size and response time.

**Why:** 500 is the documented limit of the most common storefront platform, so no real cart is refused.
It keeps the one `whereIn` far below every driver's parameter limit, and it gives the contract an explicit
bound next to the quantity cap (D-21) and the subtotal cap (D-28).

**Rejected:**
- *100 lines:* faster to validate, but no major platform documents 100 as its limit, and B2B carts can be
  longer.
- *No cap:* it leaves an HTTP 500 reachable in principle, and a reviewer would ask why quantity is capped but the
  number of lines isn't.

**Trade-offs:** The cap is a contract bound, not a defence against a huge request. Laravel validates every
`items.*` line even when the `items` rule itself has failed, so a 10,000-line request still costs about
2 s before its 422. Request-size limits and rate limiting at the web server or proxy are the usual defence
against that cost, and they are outside this API. A genuine cart of more than 500 lines has to be split.

## D-35: A price tie goes to the vendor that reached the price first
**Decision:** When several offers share a product's lowest price, the offer whose price was set earliest
wins. `vendor_offers.price_changed_at` records when each offer last changed its price, and the
`VendorOffer::cheapestFirst` scope sorts by `price`, then `price_changed_at`, then `vendor_id`. Vendor id
only decides when two times are identical. The catalogue and `PriceResolver` share the scope, so the price a
customer sees, the quote and the placed order always name the same vendor. This replaces the
lowest-vendor-id tie-break from D-03.

**Context:** Under D-03, a price tie went to the lowest vendor id. A review raised the flaw: a vendor with a
low id could match every competitor's price and win every tie. It would never have to undercut, and nobody
else could ever win a tie against it. For example:

| Product | Who set the low price first | Vendor 1 then matches | Lowest vendor id | Price-time priority |
|---|---|---|---|---|
| Pen | vendor 3 at $1.50 (Mar 1) | $1.50 (Mar 5) | vendor 1 | vendor 3 |
| Notebook | vendor 2 at $4.00 (Feb 10) | $4.00 (Mar 5) | vendor 1 | vendor 2 |

Under price-time priority, matching wins nothing. To take the pen, vendor 1 has to drop to $1.49, which is
the competition a marketplace wants. It cuts both ways: whoever holds a price can be undercut by a cent, so
no vendor holds a product forever. A new price restarts the clock. If vendor 3 raises the pen to $1.60 on
Mar 8 and drops back to $1.50 on Mar 10, vendor 1 (at $1.50 since Mar 5) now wins.

**Real-world precedent:**
- **Exchange order books** (NASDAQ, the London Stock Exchange and most others) use price-time priority: the
  best price trades first, and among equal prices the earliest order does. Amending an order's price sends
  it to the back of the queue, just as a price change restarts `price_changed_at` here.
- **Retail marketplaces** (the Amazon Buy Box, Walmart Marketplace) don't use time. They score sellers on
  landed price plus seller quality, such as fulfilment, rating, stock and delivery speed. When sellers are
  close, Amazon shares the Buy Box between them over time.

**Options considered:**
- **Price-time priority** (chosen): deterministic, it rewards the vendor that moved the price, and the only
  way to take a tie is to undercut.
- **Lowest vendor id** (the old D-03 rule): deterministic and simple, but it gives a permanent advantage to
  the oldest vendors and rewards price-matching.
- **Rotating tied vendors**, like the Buy Box: fair over time, but not deterministic. The review screen
  could quote one vendor while the order goes to another, which breaks the rule that the quote and the
  order agree (`10-architecture.md`).
- **Splitting the quantity across tied vendors:** extra sub-orders, a rounding question for every odd
  quantity, and no common precedent.
- **A composite seller score:** the real-world answer, but there is no rating, stock or shipping data in the
  assignment's scope.

**How the time is kept:** `VendorOfferObserver` sets `price_changed_at` on save whenever the price changes
and no time was given explicitly. A create counts as a change. Saving the same price, or changing any other
attribute, keeps the offer's place. An explicit time (from the seeder or a test) is kept. The logic sits in
an observer, not the model, because models hold only relations, casts, scopes and accessors
(`20-laravel.md`).

**Trade-offs:**
- **Prices never change in the running app,** because nothing in the brief allows vendors to edit offers.
  The seeder sets each offer's time explicitly and includes two ties:
  - Notebook: Vendor A set 500 first, so A wins, and the reference cart is unchanged.
  - Ballpoint pens: Vendor C set 400 before Vendor A matched it, so C wins despite A's lower id.

  The tests cover restarting the clock.
- **Only Eloquent saves restart the clock.** The observer runs on `saving`, so a mass write
  (`VendorOffer::query()->update()`, `upsert`, `insert` or raw SQL) that changes a price keeps the offer's
  old place in a tie. Nothing in the app writes prices that way. A future bulk price import would have to
  set `price_changed_at` itself.
- **Times are stored to the second,** so two offers set in the same second fall back to the lowest vendor
  id. That keeps the result deterministic in the rare case.
- **The column was added to the original catalogue migration** rather than a new one. The app has never been
  deployed, setup is always `migrate:fresh --seed`, and SQLite can't add a column whose default is
  `CURRENT_TIMESTAMP` to an existing table. In a deployed app it would be a new migration with a backfill.
- **The time isn't part of the API.** `GET /api/products` still shows only the winning offer (D-32), so the
  contract is unchanged.

## D-36: Framework guardrails: strict models, JSON errors, strict types and Larastan
**Decision:**
- `AppServiceProvider` calls `Model::shouldBeStrict(! $this->app->isProduction())`. Outside production,
  each of these throws:
  - a lazy load (an N+1 query)
  - reading an attribute that wasn't loaded
  - a dropped mass assignment
- `bootstrap/app.php` renders every exception on `api/*` as JSON (`shouldRenderJsonWhen`), whatever the
  `Accept` header says.
- Every PHP file declares `strict_types=1`. Pint's `declare_strict_types` rule enforces it.
- Larastan (PHPStan for Laravel) runs at level 6 over `app`, `bootstrap/app.php`, `config`, `database`,
  `routes` and `tests`.

**Context:** These were set up with the skeleton (commits `e7cc920` and `8196b3f`) and recorded only in
commit bodies and `20-laravel.md`. They decide what fails loudly, so a reviewer should find them here.

**Worked example:**
| Situation | With the guardrails | Laravel's defaults |
|---|---|---|
| `OrderResource` reads `subOrders` that `withDetails` didn't load | `LazyLoadingViolationException` in tests and locally | one extra query per order, silently |
| `is_loyal` on a customer loaded without `withCount('orders')` | `MissingAttributeException`, which a test pins | `null >= 3` is false, so a loyal customer silently loses the discount |
| `curl -X POST localhost:8000/api/orders` with an invalid cart and no `Accept` header | 422 with the JSON errors | a 302 redirect to the previous page |
| `Money::percentOf('12', 500)` | `TypeError` | `'12'` is silently coerced to 12 |

**Real-world precedent:**
- Laravel's Eloquent documentation shows these strictness checks switched on outside production, with
  `! $this->app->isProduction()`.
- Its error-handling documentation uses `shouldRenderJsonWhen` to render a path prefix's exceptions as JSON.

**Options considered:**
- Strict models always, only outside production (chosen), or never.
- Larastan at level 6 (chosen), at level 8 or 9, or no static analysis.

**Why:**
- Strict models turn the no-N+1 rule in `20-laravel.md` from a review item into a failing test. Production
  keeps Laravel's default, so a missed eager load there costs a query instead of a 500 for a customer.
- A JSON API should answer every client in JSON. Without the renderer, an SPA or `curl` that forgets
  `Accept: application/json` gets a redirect or an HTML error page.
- Level 6 requires a type on every property, parameter and return. Measured on this code, level 7 reports
  15 errors, level 8 reports 37 and level 9 reports 200. None of them is a bug. Each is a proof PHPStan
  can't make:
  - that an array built in order is a `list`
  - that a relation backed by a foreign key isn't `null`
  - that framework and JSON values aren't `mixed`

  Silencing them would take casts and annotations that make the code harder to read without catching
  anything.

**Trade-offs:**
- In production, a missed eager load is a silent N+1.
- In production, `is_loyal` without the count reads `null` and returns false. Both callers (`QuoteCart` and
  `Customer::forPicker`) load the count, and `CustomerLoyaltyTest` fails if the accessor is read without it.
- Raising the Larastan level later means fixing those reports. It doesn't change the design.

## D-37: Ids and quantities must be JSON integers, and `items` must be a list
**Decision:** `CartRequest` validates `customer_id`, `items.*.product_id` and `items.*.quantity` with
`integer:strict`, and `items` with `list`. `customer_id`, `items` and `items.*.quantity` also get `bail`, as
`product_id` already had, so each bad id or quantity, or an `items` that isn't an array, gets one message.
Without `bail` on the quantity, a numeric string out of range failed twice: `"0"` is not an integer *and*
less than 1, because Laravel's size rules read a numeric string as a number.

**Context:** The backend audit sent unusual JSON to the cart endpoints. Laravel's default `integer` rule
checks PHP's `FILTER_VALIDATE_INT`, not the value's type, so it accepted `"12"`, `12.0` and `true`, and the
`(int)` casts then turned them into numbers. `array` also accepted a JSON object for `items`. The user chose
to reject these inputs.

**Worked example** (seed data; a JSON `true` is coerced to 1):
| Request | Before (`integer`, `array`) | After (`integer:strict`, `list`) |
|---|---|---|
| `"quantity": 12` | 200 | 200 |
| `"quantity": "12"` | 200, priced as 12 units | 422 "The items.0.quantity field must be an integer." |
| `"quantity": 12.0` | 200, priced as 12 units | 422, the same message |
| `"quantity": "0"` | 422 "must be at least 1." | 422 "The items.0.quantity field must be an integer." only; before `bail` it also said "must be at least 1." |
| `"customer_id": true`, `"product_id": true`, `"quantity": true` | 200: customer 1 (Dana Loyal, so loyalty applies), product 1 (Headphones), 1 unit, total 8550 | 422 on all three fields |
| `"items": {"first": {"product_id": 3, "quantity": 1}}` | 200 | 422 "The items field must be a list." |

**Real-world precedent:**
- OpenAPI and JSON Schema describe an id as `type: integer`. A validator for either rejects the string
  `"12"` and the boolean `true`.
- Laravel's lenient `integer` suits HTML forms, where every value arrives as a string. Laravel's
  documentation warns that the rule checks only what `FILTER_VALIDATE_INT` accepts, not the variable's type.
  `integer:strict` checks the type itself (`is_int` in the validator's source). This API accepts JSON only.

**Why:**
- A boolean that silently becomes customer 1, the loyal one, is exactly the kind of quiet coercion a
  pricing API shouldn't do. Rejecting it surfaces the client bug, the same reasoning as rejecting a repeated
  product in D-14.
- `list` keeps the contract's "items is an array" literal. It also keeps error keys such as
  `items.0.product_id` pointing at the line the client sent.
- The SPA sends TypeScript numbers and arrays, so it loses nothing.

**Rejected:** *Keeping the lenient rules and documenting them.* It is friendlier to sloppy clients, but it
lets `true` or `"12"` reach pricing. A reviewer probing the API would find it.

**Trade-offs:**
- `12.0` is rejected, although JSON Schema counts a number with a zero fraction as an integer. JavaScript
  never writes an integer that way, so only a hand-written or float-based client would send it.
- Form-encoded requests, where every value is a string, are not supported. The API is JSON only (D-01).

## D-38: `POST /api/orders` takes an optional `Idempotency-Key`
**Decision:**
- **The header.** `Idempotency-Key` is an optional header of at most 255 characters. A missing or empty
  header places a new order every time, as before.
- **Where the key lives.** It is stored on the order (`orders.idempotency_key`, unique), together with a
  sha256 fingerprint of the validated cart: the customer and the lines, in cart order.
- **The insert.** `OrderPlacer` inserts the order with Eloquent's `createOrFirst` on the key. If an order
  already holds the key, the unique index rejects the insert and that order is returned. Nothing else is
  written and no job is queued.
- **Same key, same cart:** `201` with the stored order and `Idempotent-Replayed: true`.
- **Same key, different cart:** `422` on `idempotency_key`, "This Idempotency-Key was already used with a
  different cart."
- **The quote endpoint** ignores the header, because it writes nothing.

**Context:** The audit found that two identical submits, such as a double-click or a retry after a timeout,
placed two orders, notified every vendor twice, and counted twice towards loyalty (D-18). The SPA's disabled
submit button (`60-react.md`) stops a double-click. It can't stop a retry after a timeout, when the first
request may already have committed. The user chose to implement the key rather than only document the gap.

**Requirement served:** Backend 4 ("create one order with vendor sub-orders") and Task 3 (one notification
per sub-order). A retried submit must still mean one order and one notification per vendor. Frontend 5
(submit the order) is the caller.

**How the SPA uses it** (`60-react.md`, D-45):
- **Where the key lives:** in the cart's state, as `checkout_key`.
- **When it is made:** the first time a cart is submitted, with `crypto.randomUUID()`.
- **Retries send the same key,** a retry after a timeout or a network error included. The key is saved in
  `localStorage` with the cart, so the same key is sent even after a reload.
- **A change makes a new key:** changing the lines or the customer clears the key, because it is a new
  order, and the next submit makes a new one.
- **A successful order** clears the cart, and its key with it. Ordering the same goods again later is a new
  order with a new key, not a replay.

**Worked example** (the seeded reference cart from Dana Loyal, who has 3 orders):
| Two submits | No key | The same key twice | The same key, then another cart |
|---|---|---|---|
| First response | 201, order 4 | 201, order 4 | 201, order 4 |
| Second response | 201, order 5 | 201, order 4, `Idempotent-Replayed: true` | 422 on `idempotency_key` |
| Orders and jobs | 2 orders, 4 jobs | 1 order, 2 jobs | 1 order, 2 jobs |
| Dana's `orders_count` | 3 → 5 | 3 → 4 | 3 → 4 |

**Real-world precedent:**
- **Stripe** accepts an optional `Idempotency-Key` header of up to 255 characters on `POST` requests and
  suggests a V4 UUID. A repeat returns the first request's result. A repeat whose parameters differ from the
  first is an error. A replayed response carries `Idempotent-Replayed: true`. Stripe prunes keys after 24
  hours.
- **The IETF draft** "The Idempotency-Key HTTP Header Field" (httpapi working group) answers a key reused
  with a different payload with 422, and calls the comparison an "idempotency fingerprint".
- **Laravel's `createOrFirst`** is the framework's own create-or-find idiom. It catches the unique-constraint
  violation, inside a savepoint when a transaction is open, and reads the existing row.

**Options considered:**
| Option | Verdict |
|---|---|
| **Key on the order, unique index, `createOrFirst` (chosen)** | The key is written in the same transaction as the order, so it can't exist without one. A concurrent repeat blocks on its insert until the first commits, then hits the unique index and finds the committed order, so no "in progress" state or 409 is needed. |
| Middleware that caches each response by key, with a lock | It replays the exact bytes and works for any endpoint. But the cache entry and the order are separate writes, it needs a lock and a 409 path, and it adds a store that has to agree with the database. |
| A separate `idempotency_keys` table | It is general and supports expiry. It is one more table and model for a single endpoint. |
| A required header | The IETF draft allows it. But the assignment's API takes only a cart, and a client with no key (a test, a script, a quick `curl`) keeps the plain behaviour it had before. |

**Why:**
- The unique index decides, so the guarantee holds under concurrency and needs no locking code. A blocked
  insert waits on a different thing per database. MySQL and PostgreSQL wait on the index entry. SQLite
  waits on its database-wide write lock, up to PDO's busy timeout. The result is the same: one order per
  key. This is reasoning from how the databases and `createOrFirst` behave. The tests run one request at a
  time, so they prove the sequential case only.
- **A new migration, not an edit of `…000002`** (unlike D-29 and D-35, which edited the table they changed
  before anything was deployed). The key is an optional feature layered on the order, so a migration of its
  own can be rolled back alone, and the diff shows the whole schema change in one file. Either way, setup
  runs `migrate:fresh`.
- A replay is the same row any `GET /api/orders/{id}` returns. There is no second copy of the response to
  keep in step.
- A placement that fails rolls back together with its key, so retrying with the same key places the order.
  That is the outcome a customer retrying a failed checkout wants. Stripe instead replays a request that
  failed part-way.

**Trade-offs:**
- **Keys never expire.** Reusing a key months later still replays its order. Stripe prunes keys after 24
  hours.
- **A replay shows the order as it is now,** for example a sub-order that has since been `notified`, not
  the first response byte for byte.
- **The status is 201 even on a replay,** following Stripe, which replays the first request's status,
  although that request created nothing.
- **The body is validated and priced before the key is looked up.**
  - A replay of a cart that has since become invalid gets that 422 instead of the stored order. A product
    could have lost its last offer, or a price rise could have pushed the subtotal over the $999,999.99 cap
    (D-28).
  - No endpoint changes or removes an offer, so in this app that takes a change made outside the API.
  - Every replay also runs the pricing pipeline (the customer, the offers and the discount engine) and
    throws the result away.
  - Looking the key up before validation and pricing would close both gaps, at the cost of a lookup step
    ahead of the FormRequest.
- **Keys are global, not per customer,** because there is no authentication (D-07). The fingerprint
  includes the customer, so another customer's cart with the same key is a 422, never their order.
- **A failure after the commit keeps the key.** If the order commits and the request then fails with a 500
  (while reading the order back, or while pushing its jobs to the queue), a retry with the key replays the
  committed order and queues nothing.
  - If the job push was what failed, those vendors are never notified, and their sub-orders stay `pending`.
    That is the same honest record as a job that ran out of retries (D-08).
  - Without a key, the same retry would place a duplicate order.
- **Order of lines matters.** The same lines in another order are a different fingerprint, so the repeat
  gets 422. A real client resends the same body, so this only catches a client that rebuilt its cart.

## D-39: The seeded prior orders are fixed and match the catalogue
**Decision:** The seeder gives Dana Loyal three fixed prior orders. Each holds one unit of a product no
discount rule covers, from the vendor that sells it cheapest, at that vendor's seeded price:
| Order | Placed | Item | Vendor | Total |
|---|---|---|---|---|
| 1 | 21 days before seeding | Notebook ×1 (Stationery) | Vendor A | 500 |
| 2 | 14 days before | Coffee mug ×1 (Home) | Vendor B | 1200 |
| 3 | 7 days before | Desk lamp ×1 (Home) | Vendor C | 3200 |

They are still built with factories, not through `OrderPlacer`, so seeding queues no job. Their sub-orders
are marked `notified`, because their vendors were told when they were placed.

**Context:** The audit found the seeded orders were random factory data. Each held one item of a random
product from a random vendor, at a random total from $5 to $500. So `GET /api/orders/1` could show a vendor
selling something it has no offer for (or the Wall clock, which has no offers), at a price no offer has, with
a sub-order `pending` forever. The data also changed on every `migrate:fresh --seed`.

**Real-world precedent:**
- **Common practice splits the two jobs.** Factories make random data for tests. The data people read (a
  demo, a screenshot, a README) is fixed, so everyone sees the same thing.
- **This repo already does that** for the catalogue: every price, and every time used to break a tie, is
  fixed in the seeder (D-35). Now the orders are fixed too, so the README can say "order 1 is a Notebook".

**Options considered:**
| Option | Verdict |
|---|---|
| **Fixed factory orders that match the catalogue (chosen)** | Deterministic and consistent with the live data. No job is queued. |
| Place them through `PlaceOrder` | Every number is real by construction. But it queues three `NotifyVendorJob`s at seed time, so the first `queue:work` would log notifications nobody asked for. |
| Keep the random orders | They only exist to make Dana loyal. But they're the first thing `GET /api/orders/1` shows. |

**Why these three:** no discount rule covers Stationery or Home, and one unit is under the quantity threshold.
So a stored total with no discounts is exactly what the API would have produced (before Dana was loyal:
she had 0, 1 and 2 prior orders). Each comes from a different vendor, so all three vendors have an order
history.

**Trade-offs:** The orders are dated against the seed time, so their "21 days ago" moves with each reseed. If
a seeded price changes, this table must change with it. Seeding still needs Faker (a dev dependency),
because the factories fill their other columns with it.

## D-40: Smaller API and schema conventions
These choices are visible in the code but small enough to share one entry. Each is a default kept on
purpose.

**Deleting a referenced row is refused.** Every foreign key uses Laravel's default, which restricts the
delete (SQLite enforces foreign keys by default, `DB_FOREIGN_KEYS=true`). So a product, vendor or customer
that appears in any order can't be deleted.
- **Why:** nothing in the assignment deletes anything, and a cascade would erase order history. Retiring a
  product is already possible without a delete: remove its offers, and it is listed with `best_offer: null`
  and can't be ordered (D-26).
- **Alternative:** `nullOnDelete()` on `order_items.product_id` and `vendor_id`. The snapshots (D-29) would
  keep a past order readable. It would also make every reader handle a missing product id, for a delete no
  endpoint performs.

**Each applied discount is a row** in `order_item_discounts` (`rule_key`, `label`, `scope`, `amount`), not a
JSON column on `order_items`.
- **Why:** the amount is an integer cents column with a foreign key to its item, and `scope` is cast to
  `DiscountScope`, like every other money column and enum in the schema (D-02). The order's discount summary
  is grouped from these rows (D-33), and the totals for each rule are a plain `SUM … GROUP BY rule_key`.
- **Alternative:** a `discounts` JSON column on `order_items`. It saves one table and model, but the amounts
  would have no column type, and the totals for each rule would need the database's JSON functions.

**Discount labels are English text built by the server.** For example `Electronics −10%`, `10+ units −5%`
and `Loyal customer −5%`. The "−" is the minus sign, U+2212, not a hyphen.
- **Why:** labels are stored with each discount as a snapshot (D-29), and the SPA shows them as they are
  (D-33). Localisation is out of scope (`00-mission.md`).
- **Trade-off:** Laravel's `JsonResponse` escapes non-ASCII characters by default, so the raw JSON reads
  `"Electronics \u221210%"`. Any JSON parser turns it back into `−`, so only someone reading raw `curl`
  output sees the escape.

**A 201 carries no `Location` header.** `POST /api/orders` returns the whole order in the body, with its
`id`, and `GET /api/orders/{id}` is the documented way to read it again.
- **Why:** RFC 9110 lets a 201 identify the new resource through `Location`, but it doesn't require it. The
  SPA reads the id from the body.
- **Adding it later:** one `->header('Location', …)` in `OrderController::store` and a test assertion.

**Stack traces appear locally.** `.env.example` sets `APP_ENV=local` and `APP_DEBUG=true`, Laravel's own
defaults.
- **What debug mode adds:** any error the framework renders gets `exception`, `file`, `line` and `trace`
  keys. That covers a 500, and a 404 for an unknown route such as `/api/nope` or `/api/orders/abc`.
- **What it doesn't change:** the bodies the app builds itself are the same in both modes. A 422 is
  `{message, errors}`, and an unknown order id is `{"message": "Order not found."}` (D-27).
- **In production:** `APP_DEBUG=false` reduces a 500 to `{"message": "Server Error"}`, and a route 404 to
  its message alone. That is what `70-api-contract.md` means by "never leaks a stack trace (`APP_DEBUG=false`
  outside local)".

**Response conventions follow Laravel's defaults and the large public APIs.** These are the conventions
listed in `70-api-contract.md`:
- **Keys are snake_case** (`discount_total`, `sub_orders`), and the SPA's TypeScript types use the same
  keys, with no renaming layer.
  - **Why:** Eloquent attributes and API Resources are snake_case. Stripe's and GitHub's APIs use snake_case
    too. A camelCase mapping in the SPA would be one more place for the shapes to drift apart (D-33).
  - **Rejected:** camelCase in the JSON, as Google's JSON style guide recommends. Every Resource would have
    to rename every key.
- **Every resource response is wrapped in `data`.** This is the `JsonResource` default, and JSON:API also
  puts its payload under a top-level `data`. Errors keep Laravel's unwrapped `{message, errors}`.
  - **Why:** the default leaves room for `meta` and `links` (pagination, D-32) next to `data` without
    breaking clients.
  - **Trade-off:** the SPA reads `response.data` one level down.
- **Timestamps are ISO-8601 in UTC with a `Z` suffix**, for example `"placed_at": "2026-12-07T18:30:00Z"`.
  `OrderResource` uses `toIso8601ZuluString()`, and the app's timezone is UTC.
  - **Why:** RFC 3339 is the internet profile of ISO-8601. GitHub's API writes times this way. JavaScript's
    `Date` parses it directly, and the value reads plainly in `curl` output.
  - **Rejected:** Unix seconds, as Stripe sends them. They are compact, but unreadable in raw JSON.
- **There's no version in the path:** the routes are `/api/orders`, not `/api/v1/orders`.
  - **Why:** the only client is the SPA in the same repository, and any contract change updates both sides in
    one commit (the change discipline in `70-api-contract.md`). Stripe and GitHub version by header
    (`Stripe-Version`, `X-GitHub-Api-Version`) rather than by path.
  - **Adding it later:** a `v1` prefix on the route group. The Vite proxy forwards all of `/api` (D-30), so
    it wouldn't change.

## D-41: The cart lives in the client and is sent whole with each request
**Decision:** The API keeps no cart: no `carts` table, no cart id and no session. The SPA holds the cart in
its own state, a reducer with context (`60-react.md`). It sends the whole cart, `customer_id` and every line,
with each `POST /api/cart/quote` and `POST /api/orders`. Both are `POST`s because they carry that body, even
though the quote writes nothing (D-09).

**Context:** Backend 1 says "accept a cart input". It doesn't say whether the server stores the cart
between requests, as many storefronts do, or receives it complete.

**Worked example** (the reference cart: 3 products, then review, then submit):
| | Cart sent whole (chosen) | Cart stored on the server |
|---|---|---|
| Requests while shopping | none: adding to the cart and changing quantities happen in the SPA | one per change: the first add creates the cart, then 2 more adds, and one more for every quantity change |
| Requests to review and submit | 2: the quote and the order | 2: the quote and the order, each naming the cart id |
| Total for this cart | **2** | at least 5 |
| Server state before the order | none | `carts` and `cart_lines` tables, plus an anonymous cart token (there is no login, D-07), its expiry and cleanup |

**Since D-44** the cart also asks for a quote after each pause in editing. Quotes write nothing, and a
stored cart would need the same reads to show its prices, so the comparison above still holds.

**Real-world precedent:**
- **Sent whole:** Stripe Checkout Sessions and Stripe's invoice previews (`invoices/create_preview`) take
  every line item in one request. Shopify's Admin API `draftOrderCalculate` prices a complete set of line
  items without saving anything, which is what our quote does.
- **Stored on the server:** Shopify's Storefront Cart API (`cartCreate`, `cartLinesAdd`) and commercetools
  Carts keep a cart on the server. That makes cross-device carts, abandoned-cart recovery and stock
  reservation possible. None of those is in the brief.

**Why:**
- The brief's flow (browse, add to cart, review, submit) needs the server only to review and to submit. The
  quote prices any cart it is given, so the server stays the only source of prices (D-09) without storing
  anything first.
- A stored cart needs an owner. Without authentication (D-07) that means an anonymous token, expiry and
  cleanup, none of which traces to `ASSIGNMENT.md` (`00-mission.md`).
- Every check sees the complete cart in one request: the line cap (D-34), the duplicate check (D-14), the
  subtotal cap (D-28) and the Idempotency-Key fingerprint (D-38).

**Trade-offs:**
- A cart can't move between devices. A reload keeps it, because the SPA saves it in `localStorage`
  (D-45), the frontend choice this entry left open.
- There is no abandoned-cart data and no stock reservation. Both are out of scope.
- Each quote sends the whole cart again: at most 500 lines, about 15 KB (D-34).
- **Upgrade path:** cart endpoints that store the lines and pass them to the same `CartInput`. The pipeline
  doesn't change.

## D-42: Frontend stack and tooling
**Decision:**
- **The app** starts from the default `create-vite` react-ts template: Vite 8, React 19 and TypeScript. It
  is committed unchanged, as the backend skeleton was (D-13). It is pruned in the next commit, which also
  adds the test and formatting tooling and the `/api` proxy.
- **TypeScript** runs with `strict` and `noUncheckedIndexedAccess`, so `errors['items.0.quantity']` is typed
  `string[] | undefined`.
- **Linting:** ESLint with the react-hooks rules, plus Prettier with `eslint-config-prettier`.
  `npm run lint` runs both (`eslint . && prettier --check .`), so the definition of done keeps its four
  commands (`80-workflow.md`).
- **Tests:** Vitest with React Testing Library, user-event, jest-dom and jsdom. Tests mock the API at the
  `api/client.ts` boundary (`50-testing.md`).
- **Styling:** one plain stylesheet. No CSS framework and no component library.
- **Server data** is loaded by one small hook, `lib/useRequest.ts`, not by a data-fetching library. It
  aborts a request whose key changed, can wait for a key to settle, keeps the previous data while the next
  request runs, and exposes `{data, error, isLoading, reload}`. `api/client.ts` stays the only `fetch`.
- **Node:** `package.json` declares `^22.22.2 || ^24.15.0 || >=26.0.0`. That is jsdom 31's range, the
  strictest of the dev tools.

**Context:** The brief asks for "a simple frontend application using React" with "clean structure, API
integration, usability, and basic loading/error states", not production polish. `60-react.md` asks for
strict TypeScript, ESLint with the react-hooks rules, Prettier, and as few dependencies as possible.

**Options considered:**
| Choice | Taken | Rejected |
|---|---|---|
| Linter | ESLint, which runs the official react-hooks plugin that `60-react.md` names | Oxlint, the template's new default: faster, but the official plugin runs only in ESLint |
| Test runner | Vitest: it shares the Vite config and transforms, and runs Jest-style tests | Jest: a second transform pipeline (Babel or ts-jest) for the same code |
| DOM | jsdom, the environment most Testing Library examples assume | happy-dom: faster, but a less complete DOM |
| Styling | one CSS file, semantic HTML | Tailwind, CSS Modules, a component kit: setup or dependencies a page of tables and forms doesn't need |
| Server data | `useRequest`, about 80 lines | TanStack Query or SWR: caching, deduplication and retries that five calls don't need, plus a provider and a concept a reviewer must know. React 19's `use()` with Suspense: it needs a cache for its promises, which is the same library again |

**Precedent:** `create-vite` is the setup React's own documentation lists for building a React app without
a framework. Vitest is the test runner built for Vite, and React Testing Library is the usual choice
for testing React components by what the user sees.

**Why:** Every tool is the default of the ecosystem the app already uses, so a reviewer sees nothing
unusual. Putting Prettier inside `lint` means one command catches both lint and formatting, and
`noUncheckedIndexedAccess` makes lookups in the 422 `errors` map type-safe.

**Trade-offs:**
- `useRequest` has no cache. Leaving the shop and coming back loads the products again, which is one small
  request. Moving to TanStack Query later would replace the hook's call sites, not the API client.
- The newest Vitest and jsdom need a newer Node than the README used to ask for: 22.22.2 or later, or
  24.15 or later, instead of 20.
- The plain stylesheet means the UI is functional rather than polished, which is what the brief asks for.

## D-43: The SPA uses React Router, with one URL per screen
**Decision:**
- **Routes:**
  - `/` is the shop: the products and the cart.
  - `/review` reviews the order and submits it.
  - `/orders/:id` shows a placed order.
  - Any other path shows a not-found page.
- **Declarative mode:** `<BrowserRouter>` in `main.tsx`, and `<Routes>` in `App.tsx`. Tests render the same
  `App` inside a `<MemoryRouter>`.
- **The order page always loads `GET /api/orders/{id}`.** After a submit, the SPA navigates to
  `/orders/{id}`, taking the id from the 201 body, and replaces `/review` in the history. It doesn't pass
  the body through router state.

**Context:** Frontend 4 to 6 are three screens: review, submit, then the created order. The user chose
URLs over in-memory steps. D-33 already gave the order its own `GET`, "so the order screen still works
after a reload or from a shared link".

**Worked example** (the reference cart, placed as order 4):
| | React Router (chosen) | In-memory steps |
|---|---|---|
| After submitting | `localhost:5173/orders/4`, read from `GET /api/orders/4` | the same screen, at `localhost:5173/` |
| Reload on the order screen | order 4 again | back to the shop; the order is gone from view |
| Sending the link to someone | opens order 4 | opens the shop |
| Browser back from the order | back to the shop: the submit replaces `/review` in the history | leaves the app |
| Dependencies | `react-router` | none |

**Real-world precedent:**
- Shopify's order status page and Amazon's order details each have their own URL, and that URL can be
  reloaded and shared.
- React Router is one of the routers React's documentation suggests for an app built without a framework.
- Replacing the form's URL after a successful submit follows the usual post/redirect/get pattern, so Back
  doesn't return to a submitted form.

**Options considered:**
| Option | Verdict |
|---|---|
| **React Router, declarative mode (chosen)** | The standard library, and the smallest form of it: no loaders or actions, which would duplicate `useRequest` (D-42) |
| React Router data mode (`createBrowserRouter`, loaders) | Loading moves into route modules, a second data-loading pattern beside `useRequest` |
| In-memory steps (`useState`) | No dependency, but the order screen is lost on reload and the order endpoint goes unused |
| A hand-written `history.pushState` router | No dependency, but it is code a reviewer has to read and trust, where a standard library would do |

**Why:**
- The order URL makes D-33's promise real.
- Reading the order back with `GET` means the order screen has one code path, whether it opened from a
  submit, a reload or a link. The data is the stored snapshot either way, so it is what the 201 returned.
- Router state isn't typed: an `Order` read from it would need a cast or a runtime check.

**Trade-offs:**
- **One dependency.** React Router 8 needs Node 22.22 or later, which the test tools already require
  (D-42).
- **One more request.** The order screen asks for an order the submit has just returned. That costs one
  `GET` and a brief loading state.
- **A server fallback in production.** A deep link like `/orders/4` needs the web server to answer every
  path with `index.html`. Vite's dev and preview servers already do; a production host would be configured
  the same way.

## D-44: The cart is priced live by the server, after a pause in editing
**Decision:**
- **When it asks:** the cart asks for `POST /api/cart/quote` 300 ms after the last change to its lines or
  its customer. Several quick changes give one request.
- **Stale requests** are aborted. A slow response for an older cart can never replace a newer one
  (`useRequest`, D-42).
- **While a new quote loads,** the previous figures stay on screen, dimmed, under "Updating prices…".
  `aria-live` announces the change.
- **Each line** shows the vendor, unit price, labelled discounts and line total from the quote. The cart
  shows the quote's subtotal, its discount summary (D-33) and its total.
- **No quote** is requested until a customer is chosen (D-46) and the cart has a line. Until then a line
  shows the catalogue's vendor and unit price only, with no totals, because the SPA doesn't multiply.
- **The review page** asks for a fresh quote with no delay each time it opens, and shows that one.
- **No "prices changed" notice** between the quote and the order. Nothing in the API changes an offer
  (D-17). The order screen shows the order as placed, which is the record.

**Context:** Frontend 3 asks the SPA to "display the selected vendor/price and applicable discounts", and
Frontend 4 asks for a review before submitting. The SPA may not calculate prices (D-09), so any figure the
cart shows has to come from a quote. The user chose live pricing in the cart over pricing only at the
review.

**Worked example** (Dana builds the reference cart in the browser: choose the customer, add 3 products,
type 3 quantities, then open the review):
| | Live, after a 300 ms pause (chosen) | Live on every change | Only at review |
|---|---|---|---|
| Quote requests while shopping | 4, measured (one per pause) | 6 or more (typing "12" is two changes) | 0 |
| Quote requests at review | 1 | 1 | 1 |
| When "Electronics −10%" and $287.85 first appear | in the cart, while editing | in the cart, while editing | only on the review page |

**Real-world precedent:**
- Shopify's cart page and Amazon's cart recalculate the totals on the server each time a quantity changes,
  without leaving the cart.
- Waiting for a pause before sending input-driven requests is the usual debounce pattern, as in
  search-as-you-type.

**Options considered:**
- a live quote after a pause (chosen)
- a live quote on every change
- a quote only on the review page

**Why:**
- The customer sees the discount engine at work while choosing quantities, which is what Task 4 is about.
  Ten packs of pens show "10+ units −5%", and choosing Dana adds "Loyal customer −5%".
- Every figure still comes from the server, through the same endpoint the review uses.
- The pause keeps typing from sending a request per keystroke, and aborting keeps responses that arrive out
  of order harmless.

**Trade-offs:**
- **More requests than pricing only at review,** about one per pause. Quotes write nothing.
- **Briefly stale figures.** For about 300 ms plus the request, the figures belong to the previous cart.
  They are dimmed and marked "Updating prices…".
- **Two copies of the price on screen.** The cart and the review page each ask for their own quote. They
  can't disagree for the same cart, because both come from the same pipeline.

**"Applicable discounts" (Frontend 3) means the discounts that apply to this cart.** The cart, the review
and the order show the discounts in the server's response: the rules that apply to these lines, for this
customer. The product list advertises none. The user chose this reading.
- **Worked example:** Ballpoint pens (10-pack) are listed at $4.00 from Vendor C. "10+ units −5%" (−$2.00)
  appears on the cart line when the quantity reaches 10, and not before.
- **Real-world precedent:** Shopify applies automatic discounts in the cart and at checkout; a badge on the
  product page is something a theme adds itself. Amazon Business, by contrast, shows quantity-discount
  tiers on the product page.
- **Rejected:** advertising the rules on the product list, for example "10+ units −5%" on every row and
  "Electronics −10%" on the USB-C cable. The API has no endpoint that describes its rules. The SPA would
  need a new `GET /api/discounts`, or its own copy of the thresholds and rates: a second copy of the policy,
  which would drift from `config/discounts.php` (D-05).
- **Adding it later:** a `describe()` method on `DiscountRuleInterface`, a `GET /api/discounts` that lists
  what each rule returns, and a hint on the product list.

**The cart keeps its lines in the order they were added; the review groups them by vendor.**
- **Why:** a line stays where it is while its quantity changes, and a 422 on `items.N` belongs to line N
  with no lookup (D-47). The review is where the order is confirmed, so it shows the split into vendor
  sub-orders (Backend 4), with each vendor's totals.

## D-45: The cart is saved in `localStorage`
**Decision:**
- **What is saved:** the cart reducer's whole state, under the key `vendor-assignment.cart.v1`.
  - The state is the API's request body, `customer_id` and `items: [{product_id, quantity}]`, plus
    `checkout_key`, the Idempotency-Key for placing that cart (D-38).
  - Product names and prices are not saved. The shop shows them from the catalogue, and the review shows
    them from the quote.
  - The cart is saved on every change.
- **Checked when it is loaded,** because a stored value can come from an older version of the app or be
  edited by hand. Anything the API couldn't accept is dropped, and the cart starts empty:
  - a value that isn't an object
  - ids that aren't positive integers
  - quantities outside 1–9999 (D-21)
  - a product twice (D-14)
  - more than 500 lines (D-34)
  - an empty checkout key, or one over 255 characters
- **Storage that refuses a read or a write** (a private mode, a full quota) gives an empty cart or a cart
  that isn't saved. It never gives an error.
- **A stored customer that the customer list no longer contains** counts as none chosen (D-46).

**Context:** D-41 keeps the cart in the client and left reload behaviour to the frontend. The user chose to
keep the cart across reloads.

**Worked example:** Dana builds the reference cart and opens `/review`, then the page reloads:
| | Saved in localStorage (chosen) | In memory only |
|---|---|---|
| After the reload | the same 3 lines, the same customer, and a fresh quote of 28785 | "Your cart is empty" |
| A submit timed out, then the page reloaded and she submits again | the saved `checkout_key` is sent again, so the API replays order 4 (D-38) | a new key, so a second order if the first one had committed |
| A product lost its last offer while saved | the line stays; the quote's 422 "The product has no available offer." shows next to it (D-47) | not applicable |

**Real-world precedent:** Storefronts keep the cart across reloads. Shopify's online store keeps a cart
token in a cookie and the cart on its servers. A client-side cart, like ours (D-41), keeps itself in the
browser's own storage.

**Options considered:**
- `localStorage` (chosen): it survives reloads and new tabs.
- `sessionStorage`: it is lost when the tab closes, and isn't shared with a new tab.
- A cookie: it is sent to the API on every request, although the API keeps no cart.
- Memory only: the cart is lost on every reload.

**Why:**
- A reload no longer throws the cart away.
- Saving the request body itself means there is nothing to translate when it is sent.
- Saving `checkout_key` with it means a reload in the middle of a checkout can't place a second order.
  Until the cart changes, it shows that attempt as unconfirmed, with the way back to its retry (D-47).

**Trade-offs:**
- **No sync between open tabs.** Each tab saves its own copy, and the last change wins on the next load.
- **A saved cart can go stale.** The quote and the order always re-price it on the server (D-17), and a
  line that can no longer be ordered shows the API's 422 next to it.
- **The key is versioned.** Changing the stored shape means a new key, and old carts are simply not read.

## D-46: The customer picker starts empty
**Decision:**
- **Placement:** the picker sits in the header, so it can be changed on any screen.
- **On a first visit** nothing is chosen ("Choose a customer…"). The cart then asks for a customer before
  it shows prices or discounts. The choice is saved with the cart (D-45), so a reload keeps it.
- **Labels:** a customer the API marks `is_loyal` shows as "Dana Loyal (loyal customer)". The SPA never
  decides loyalty itself, and the loyalty discount appears only in a quote.
- **A stored customer id that `GET /api/customers` doesn't list** shows as none chosen, so a stale cart
  never asks for a quote for an unknown customer.

**Context:** The picker stands in for signing in (D-07). It could start empty, or with the first customer
chosen. Which one it starts with changes what a first-time visitor sees.

**Worked example** (the reference cart, on a first visit):
| | Starts empty (chosen) | First customer chosen |
|---|---|---|
| Cart before choosing | the lines, and "Choose a customer to see your prices and discounts" | 28785, including "Loyal customer −5%" for Dana |
| Who gets the loyalty discount | only someone who picked Dana | everyone who doesn't change the picker |
| Clicks to the first quote | one more (choose a customer) | none |

**Real-world precedent:** A storefront prices for the signed-in customer, and a guest is never given a
returning customer's discount. A support agent's "act as customer" picker (Shopify's draft orders, for
example) starts with no customer chosen.

**Why:** The loyalty discount (Task 4, `LoyaltyCustomerDiscountRule`) is the one discount that depends on
who is buying. Making the choice explicit shows a reviewer where the loyalty discount comes from: choosing
Noah New and then Dana Loyal moves the total from 30300 to 28785.

**The list is loaded again after each order,** because an order changes `orders_count`, and can change
`is_loyal`. Noah New's third order makes him "Noah New (loyal customer)" in the picker, and his next quote
includes "Loyal customer −5%" (D-07, D-18).

**After an order the cart is emptied, but the customer stays chosen.** The reducer's `clear` keeps
`customer_id`, as a signed-in shopper stays signed in after checkout. Ordering again needs no new choice.

**An empty customer list** shows "No customers yet" in the picker, as a database migrated without `--seed`
does. The cart and the review still ask the customer to choose one: without customers nothing can be
priced, and the picker says why.

**Trade-offs:** One extra click before the first price.

## D-47: Where API errors appear, and the limits the inputs enforce
**Decision:** The SPA shows the API's own messages. They are Laravel's English validation messages, such
as "The product has no available offer.", and the SPA adds only a short heading such as "This cart can't
be ordered yet." Where each message appears depends on its field:
| The API reports | Example | Where it appears |
|---|---|---|
| `items.N.*` (422) | `items.1.product_id`: "The product has no available offer." | next to cart line N; the lines are sent in cart order, so position N is line N |
| `items` (422) | "The order subtotal must not exceed $999,999.99." (D-28) | at the foot of the cart, and on the review page |
| `customer_id` (422) | an unknown customer | at the foot of the cart |
| no response (status 0) | "Could not reach the server. …" | where the request was made, with Retry |
| 5xx | the API's own `message`: "Server Error" with `APP_DEBUG=false`, the exception's text locally (D-40) | the same, with Retry |
| a body that isn't JSON (a proxy's HTML page) | from the status: "The server had a problem. Please try again." for 5xx, "Not found." for 404, "The request failed (HTTP n)." otherwise | the same, with Retry |
| a 2xx without `data` | "The server sent an unexpected response." | the same, with Retry |
| any 422 on Place order | the cart became invalid since its quote, or `idempotency_key` | above the button, as "Your order wasn't placed.", with no retry button: the cart has to change first (pressing Place order again sends the same refused cart and gets the same 422). An `items.N.*` message also appears under that product, in its vendor group |
| any status other than 422 on Place order | a network failure, a 5xx, or no answer within 30 seconds (D-49) | "We couldn't confirm your order. Retrying is safe: it won't be placed twice.", with a retry that sends the same Idempotency-Key (D-38) |
| 404 on an order | `{"message": "Order not found."}` (D-27) | on the order page, with no retry |
| an order URL that isn't 1–18 digits | `/orders/abc` | "Order not found.", without calling the API, whose route would answer with Laravel's route-not-found text |

The cart's "Review order" link is hidden while the cart has a 422. The review page shows the messages with
a link back to the cart, where they appear next to their lines.

**The inputs enforce the API's limits:**
- A quantity is a whole number from 1 to 9999 (D-21). The − button stops at 1, and + stops at 9999.
- While a typed value is invalid, it stays in the field with "Enter a whole number from 1 to 9999.". It is
  never sent, and leaving the field puts the last valid quantity back.
- Removing a line takes the Remove button. Quantity 0 doesn't remove it (`60-react.md`).
- A cart stops at 500 lines (D-34), and adding an existing product adds to its line (D-14).

The server stays the authority. These checks only keep the SPA from sending a cart it knows is invalid. A
cart loaded from storage is checked again by the API.

**Context:** `60-react.md` asks for 422 errors "next to the relevant line where possible" and for
"loading, error and empty states" with a retry. The API names a line's error by its position in the request
(`items.1.product_id`), and errors about the cart as a whole by `items`.

**Real-world precedent:** Laravel's validation errors are keyed by the request's field path, so each error
can be shown beside the field it names. Shopify's cart page shows a line's problem (sold out, a quantity
limit) on that line. Browsers do the same for `<input min max>`: a value out of range is flagged, not sent.

**Options considered:**
| Option | Verdict |
|---|---|
| **Errors by field, the API's messages (chosen)** | A message appears where it can be fixed, and the SPA has no copy of the validation rules |
| One banner with every message | Simple, but "items.1.product_id" means nothing to a customer looking at named lines |
| The SPA's own wording for each error | Friendlier, but a second list of messages that drifts from the API's |

**Why:** A message next to its line says which product to change. Keeping the API's words means a new
validation rule needs no frontend change.

**While an order is being placed,** the review page shows "Back to the cart" as plain text instead of a
link, so the obvious way out doesn't lead away from the page where the outcome first appears. Leaving
through the header or the browser's Back button is still possible and safe, because the cart is locked
and shows an unconfirmed attempt too (below). The submit is a `<form>` with a submit button, the semantic
HTML `60-react.md` asks for.

**A failed submit's message belongs to the cart it was sent for.** It is shown only while the cart still
holds the key it was sent with (`checkout_key`, D-38). Changing the lines or the customer clears the key,
and the message goes with it.
- **Worked example:** Dana's submit times out, and the review says "We couldn't confirm your order.
  Retrying is safe: it won't be placed twice." Then Noah New is chosen in the header. The message goes:
  its retry would now place Noah's order under a new key, so it would no longer be the safe retry it
  promises. A 422 and its line messages go the same way, because they were about the cart that changed.
- **Why the key and not the cart's contents:** choosing Noah and then Dana again rebuilds the same cart,
  but with a new key. A retry would then be a new order, so the old message must not come back.

**The customer picker and the cart are locked while an order is being placed.** The submit's state lives
in `PlaceOrderProvider`, above the routes, so the header and the shop can see it. While it is pending, the
picker, the product list's Add buttons and the cart's quantity and Remove controls are disabled, and the
cart says "Placing your order… The cart can't be changed until it's done."
- **Why:** a new customer, or any change to the lines, would clear the key the request was sent with. If
  that request then failed, its message would be dropped (above), although the first order may have
  committed, and the customer would never learn of it. It is the same reason the review hides "Back to the
  cart" while pending.
- **Worked example:** Dana places the reference cart and the request hangs. She clicks the header's shop
  link and raises the USB-C cable from 12 to 13. Unlocked, that edit cleared the key. The request then
  failed with "Could not reach the server." after order 4 had committed, the message was dropped, and her
  next Place order went out under a new key and placed order 5 as well. Locked, the + button stays disabled
  until the request settles.
- **Changed:** the first version locked only the picker. The frontend audit found that the shop's cart
  controls, which the header link reaches mid-request, did the same harm.
- **Leaving mid-request** (the header's shop link, or Back) is still possible and safe. The cart can't
  change until the request settles, and the key is saved with the cart (D-45). Because the state is above
  the routes, the review shows "Placing order…" or the failure, and the cart shows the failure too (below).

**The cart shows an order it couldn't confirm.** When the cart holds a key, no attempt is running, and the
last attempt wasn't refused with a 422, the cart says "We couldn't confirm your order. Retrying is safe: it
won't be placed twice.", with the failure's message, a "Review and retry" link, and "Changing the cart
starts a new order."
- **Why:** the review isn't the only place an unconfirmed attempt can be found. Its failure can arrive while
  the customer is on the shop, and a page reloaded mid-submit keeps the key (D-45) but not the outcome. A
  key at rest, without a 422, means an attempt was sent and never confirmed: a success clears it, and so
  does any change.
  The cart is where a change would start a new order, so the customer is told there, before making one.
- A key that couldn't be made sent nothing, so the cart shows no notice for it.
- **Trade-off:** after a 422 on Place order and a reload, the notice appears although the order was
  refused, because the refusal isn't saved. Its retry then shows the 422 again. A 422 there needs the cart
  to become invalid between its quote and its order, which nothing in this demo's API does (D-17).

**A key that can't be made is reported like any other failure,** instead of leaving a button that does
nothing. `crypto.randomUUID()` exists only in a secure context: HTTPS, or `localhost`, where the dev server
listens.
- **What is shown:** opened over plain HTTP from another machine, the review shows the generic failure
  ("We couldn't confirm your order. …" with "Something went wrong. Please try again."), and every attempt
  fails the same way. So the app can't place orders there.
- **Its message stays until the next attempt, even after a change to the cart.** No key was ever made, so
  nothing marks the message as stale.
- **Rejected:** a fallback that builds a v4 UUID from `crypto.getRandomValues`. That is a second key
  generator for a setup the README doesn't use.

**Trade-offs:**
- **The customer can still leave mid-request,** through the header's shop link or the browser's Back
  button. That is safe for the cart: it can't change until the request settles, and `checkout_key` is saved
  before the request (D-45), so submitting the same cart later replays the order instead of placing a
  second one.
- **Neither the customer nor the cart can be changed during a submit** (above). That is a short wait on a
  request that normally takes a few hundred milliseconds, and never more than 30 seconds: a request that
  hangs gives up then and offers the safe retry (D-49).
- Laravel's default wording for a line's field reads "The items.1.quantity field …" for the
rare errors the inputs can't prevent. The quantity limits are written twice: in the FormRequest and in the
cart (`MIN_QUANTITY`, `MAX_QUANTITY`, `MAX_LINES`).

## D-48: Smaller frontend conventions
These choices are visible in the SPA but small enough to share one entry, like D-40 for the API.

**A sub-order's status changes on screen only when the customer presses Refresh status.** There is no
polling and no push.
- **Why:** the status moves once, from `pending` to `notified`, when the queue worker runs
  `NotifyVendorJob` (D-08), and in the demo that worker is started by hand. A button makes the change
  visible on demand, with one `GET /api/orders/{id}`.
- **Rejected:**
  - polling every few seconds, which repeats a request forever on a page whose data rarely changes
  - server push (WebSockets, or server-sent events through Laravel Reverb), which is a broadcasting server
    and a client library for one status flag
- **Adding it later:** polling is a timer around `useRequest`'s `reload`, stopped once every sub-order is
  `notified`.

**`placed_at` is shown in the browser's time zone,** formatted with `toLocaleString('en-US', {dateStyle:
'medium', timeStyle: 'short'})`, for example "Dec 8, 2026, 12:39 AM". The exact UTC value stays in
`<time dateTime>`.
- **Why:** a customer reads the time an order was placed in their own time zone. The API keeps one
  unambiguous UTC value (D-40), and the display converts it. The locale is fixed because the app has no
  i18n (`00-mission.md`).

**Catalogue prices are formatted as USD** (`CATALOGUE_CURRENCY` in `lib/formatMoney.ts`).
- **Why:** `GET /api/products` sends `unit_price` without a currency, because the app has a single
  currency (D-02). Quotes and orders carry their own `currency`, and those screens use it.
- **Adding a currency later:** a `currency` key on the product resource, an additive contract change.

**Each page's `<h1>` takes focus when the page opens** (`PageHeading`).
- **Why:** after a client-side navigation, a keyboard or screen-reader user would otherwise stay on the
  link they used, on a page that has changed underneath them. Moving focus to the new heading is the usual
  practice for single-page apps, and it puts the reader at the top of the new page, where a full page
  load starts them.

**A discount is shown by the server's `label` and `amount`.** The SPA never branches on `rule_key`, which
it uses only as a React key, and it doesn't read `scope`.
- **Why:** the brief has no frontend bonus, but this is where its Bonus shows in the SPA. The Bonus asks
  for rules "resolved dynamically so additional discount rules can be added without significantly changing
  the main logic". A rule added in `config/discounts.php` (D-05) appears on the cart line, in the totals,
  on the review and on the order with no SPA change, because all four show discounts through the same
  `DiscountList` and `Totals`. A cart test shows a rule the seeded API doesn't have, "Winter sale −3%",
  from its label and amount alone.

**A failed Refresh status replaces the order with the error and a retry.**
- **Why:** `useRequest` clears its data on an error (D-42). The cart needs that: a cart whose quote was
  refused must not go on showing prices. The order page uses the same hook, so the order is hidden until a
  retry succeeds.
- **Trade-off:** keeping the last order on screen under the error would take a hook option that keeps stale
  data for one caller, or a copy of the order kept by the page. A refresh fails only when the API can't be
  reached or answers with an error, and the retry brings the order back.

**Place order is disabled while the review's quote is loading.**
- **Why:** the button sends the cart that the figures on screen were priced for. While a new quote loads
  (after a customer change, say), the figures shown belong to the previous cart, so the customer would be
  placing an order they haven't seen priced.

**A row that would read $0.00 is left out.** "Vendor discounts" is hidden for a vendor with no discount,
and "Total discounts" for an order with none. In the review and order tables, a line with no discount
says "None".
- **Why:** a −$0.00 row says nothing and makes the customer look for a discount that isn't there. The
  server records no 0¢ discount either (D-25).

**Responses aren't validated at runtime.** `api/client.ts` checks only that a success has a `data` key,
then trusts `api/types.ts`.
- **Why:** the only server is the API in the same repository. The change discipline in
  `70-api-contract.md` updates the Resources, the types and the tests in one commit, and the fixtures were
  captured from the seeded API.
- **Rejected:** a schema library such as Zod. It would be a dependency and a second description of every
  response, kept in step with `types.ts` by hand.
- **Trade-off:** a server that broke the contract would fail inside a component, not at the client
  boundary.

## D-49: Placing an order gives up after 30 seconds
**Decision:**
- `api.placeOrder` sends its request with `AbortSignal.timeout(30000)` (`ORDER_TIMEOUT_MS` in
  `api/client.ts`).
- When the time runs out, the client throws an `ApiError` with status 0 and "The server didn't answer
  within 30 seconds.", the same status as a lost connection. The review then shows "We couldn't confirm your
  order. Retrying is safe: it won't be placed twice." with a retry that sends the same Idempotency-Key
  (D-38, D-47), and the picker and the cart unlock.
- No other request has a limit.

**Context:** `fetch` has no timeout of its own. An order request the server never answered left "Placing
order…", the disabled button, and the locked picker and cart (D-47) on screen until the browser gave up,
and a reload was the only way out. D-47's table already called this case "a timeout", although the SPA set
none. The frontend audit found the gap, and the user chose to add a limit rather than only record it.

**Worked example** (Dana places the reference cart; the API commits order 4, but its response is held up):
| | No limit (before) | 30 seconds (chosen) |
|---|---|---|
| At 30 seconds | still "Placing order…", with the picker and the cart locked | "We couldn't confirm your order. …" with Retry; the picker and the cart unlock |
| Her way out | wait for the browser to give up, or reload and press Place order again | press Retry |
| What the API does | replays order 4 (D-38) | replays order 4, with `Idempotent-Replayed: true` |
| The server is still working at 30 seconds | the request just keeps waiting | the retry's insert waits on the unique key until the first order commits, then replays it (D-38) |

**Real-world precedent:**
- Stripe's official libraries give up on a request after 80 seconds by default, and can retry it with the
  same idempotency key (`maxNetworkRetries`).
- Gateways in front of an API end slow requests at about the same point: Heroku's router after 30 seconds,
  and AWS API Gateway after 29 seconds by default.
- `fetch` and axios have no default timeout, so an app that wants one sets it itself.

**Options considered:**
| Option | Verdict |
|---|---|
| **30 seconds, on placing an order only (chosen)** | Far longer than a working order takes, and about where a gateway in front of the API would cut the request anyway |
| No limit (the browser's own) | A hung order locks the review, the picker and the cart, with a reload as the only way forward |
| A limit on every request | Reads lock nothing: `useRequest` aborts them when the screen moves on, and a slow quote leaves the last figures marked "Updating prices…" (D-44) |
| A short limit, such as 5 seconds | A slow but working order would show a failure, and its retry would then wait on the first |
| An automatic retry after the limit | A retry policy (how many, how far apart) for one click the customer can already make; D-42 turned down a library's retries for the same reason |

**Why:**
- The customer always reaches a decision: within 30 seconds the review offers the safe retry, and the cart
  can be changed again.
- The retry can't place a second order, even if the first request is still running on the server, because
  the key is unique on the order (D-38).

**Trade-offs:**
- An order slower than 30 seconds shows a failure first, although it may still commit. Its retry replays
  it, so the customer sees one order, never two.
- When the browser stops waiting, PHP may still finish the request. That is the case the Idempotency-Key
  covers.
- The limit is a constant, `ORDER_TIMEOUT_MS`, not a setting.
- `AbortSignal.timeout` needs Chrome 103, Firefox 100 or Safari 16 or later, which Vite 8's default
  browser targets already exceed. An older browser would throw inside the submit's `try` and show the
  generic failure.

## D-50: A vendor offer has no stock limit
**Decision:** A vendor offer is a price only: vendor, product and unit price, with no stock or quantity
column. Every offer is treated as able to supply any quantity, so the lowest offer supplies every unit of
its product. The only limit on a line is the quantity validation, 1 to 9999 (D-21).

**Context:** The brief asks for "the best price per product (lowest) from available vendors" and says
nothing about stock or inventory. Without stock, the lowest offer is the lowest for the 1st unit and the
last, so one product always maps to one vendor and one cart line (D-14).

**Worked example** (vendor 1 offers the item at $10 and could really ship 5; vendor 2 offers $11 and could
ship 20; the customer asks for 25):
| Model | Result |
|---|---|
| **No stock (chosen)** | One line, 25 × $10 = $250, all in vendor 1's sub-order |
| One vendor per product, capped by its stock | 422 above 5 units ("only 5 available"); the customer can buy at most 5 |
| Fill from the cheapest, then the next | 5 × $10 from vendor 1 plus 20 × $11 from vendor 2 = $270, across two sub-orders |

**Real-world precedent:**
- Amazon's Buy Box picks one seller per product; the quantity is capped by that seller's stock, and other
  sellers' offers are bought separately.
- Exchange order books fill a large order across price levels ("walking the book"), the second model; in
  retail this is rare.

**Options considered:**
| Option | Verdict |
|---|---|
| **No stock (chosen)** | Matches the brief exactly: lowest price per product, one vendor per product |
| A stock column, capping the line at the winning vendor's stock | Needs stock data, a reservation inside the order transaction and a new 422; none of it is in the brief |
| Splitting a line across vendors by stock | A product could span two sub-orders, so the line becomes product plus vendor; the quantity rule would need a new answer (25 units in total, or 5 and 20); the response shape, the item snapshots, the SPA's types and the tests would all change |

**Why:** The brief defines vendor selection by price alone, and the scope rule is to build only what it
asks for. With no stock, the pipeline stays one offer per product (D-35), and a line's discounts belong to
one sub-order.

**Trade-offs:**
- An order can ask a vendor for more than it could really ship. In a real marketplace the vendor would
  reject or part-fill the sub-order after `NotifyVendorJob`.
- Adding stock later is a step between `QuoteCart` and `OrderPlacer` (`docs/BACKEND-ARCHITECTURE.md` §11).
  The capped model fits there without changing the response shape; splitting a line across vendors does
  not.

## D-51: A committed Playwright suite runs the whole stack end to end
**Decision:** `e2e/` is its own small npm package (`@playwright/test`, TypeScript, Prettier). Its tests
drive the real application:
- Chromium runs the SPA, which goes through the Vite proxy to the Laravel API, SQLite and the database queue.
- The tests read the `NotifyVendorJob` lines from `storage/logs/laravel.log`.
- `npm test` starts an isolated stack, so the developer's own app and database are never touched:
  - the API on `127.0.0.1:8100`, with `APP_ENV=e2e`, `APP_DEBUG=false`, `QUEUE_CONNECTION=database` and
    `DB_DATABASE=backend/database/e2e.sqlite`, migrated and seeded fresh
  - Vite on `:5180`, pointed at that API with `API_PROXY_TARGET` (D-30)
- The suite runs in Chromium, with one worker. A test that depends on order counts, loyalty or order ids
  reseeds first, which takes about 0.15 s.
- Every test is tagged with the `ASSIGNMENT.md` item (`@A-FE5`) and the decisions (`@D-38`) it proves.
  `e2e/README.md` holds the resulting matrix, and names the few decisions that can't be observed from
  outside, with the Pest test that covers each.

**Context:** Pest boots the app with a sync queue and factories; Vitest mocks `api/client.ts`. Each is
thorough, but neither runs the whole chain. Until now that chain was checked by hand: the `e2e-smoke` agent
drove the Playwright MCP, and left nothing a reviewer could re-run. Before handover the project needed a
repeatable proof of the brief's whole flow:
- products → cart → review → submit → order
- one notification per sub-order in `laravel.log`
- every observable decision, including the error and retry paths

**Worked example:** the reference cart, end to end (`tests/ui/journey.spec.ts`):
1. Dana adds 12 USB-C cables, 2 Headphones and 3 Notebooks. The cart shows $287.85.
2. The review shows the server's quote verbatim: Vendor A $116.85 and Vendor B $171.00.
3. Place order returns 201 and opens `/orders/4`, where both sub-orders show "Pending notification".
4. `php artisan queue:work --stop-when-empty` writes exactly two lines:
   `e2e.INFO: Vendor notified of sub-order {"order_id":4,"sub_order_id":4,…,"item_count":2,"total":11685}`
   and the same for Vendor B with 17100.
5. Refresh status shows "Vendor notified" twice.

**Why:**
- It is the only check that runs the brief's whole flow as a reviewer would, and it runs it every time.
- It proves what the other suites can't see:
  - the Vite proxy
  - the database queue and the worker
  - the log line itself
  - idempotency across a lost answer
  - the 30-second limit
  - that the screen shows the server's figures verbatim
- Keeping it on its own stack means it can run beside a developer's app, and give the same result every
  run.

**Precedent:** Playwright's own `webServer` configuration exists to start the app under test, and Laravel
Dusk does the same for a PHP app. Running the tests against a dedicated database and a production-like
`APP_DEBUG=false` is the usual way to keep end-to-end runs repeatable and honest about error output.

**Options considered:**
| Option | Verdict |
|---|---|
| **A root `e2e/` package against the real stack (chosen)** | Crosses both apps, so it lives in neither. The frontend's Vitest pattern, ESLint, tsconfig and Prettier stay as they are |
| Inside `frontend/` | Vitest's default pattern would run `*.spec.ts`. The suite needs Node globals, its own tsconfig, and ignores in three configs. It also tests the backend as much as the SPA |
| The MCP smoke run only | Not repeatable or reviewable, and it covers one happy path |
| Mocking the API throughout (`page.route`) | Fast, but it repeats what Vitest already does and can't prove the queue, the log, idempotency or the transaction |
| Cypress | Needs its own runner and has no multi-server `webServer`. The project already uses Playwright through MCP |
| Laravel Dusk | PHP-side, and it would need the SPA built into Laravel. The SPA is a separate app (D-01) |

**How the hard cases are reached, without test-only code in the app:**
- `page.route` is used only for states the seeded app can't produce:
  - a held response, to see loading states and the locks
  - a 500, a lost connection, or an answer that arrives after 30 seconds (D-49)
  - a deliberately inconsistent quote, which must render unchanged
- **A lost answer:** the test forwards the request to the real API with `route.fetch()`, so the order
  commits, then replaces the answer. That is how the retry is proved to replay the same order.
- **Changes no endpoint makes,** such as a price change, a rename, or a product losing its last offer, go
  through `php artisan tinker` and Eloquent, so `VendorOfferObserver` still restarts an offer's clock (D-35).
- **A rule added through config (backend requirement 7):** the suite's API is started with
  `APP_CONFIG_CACHE` pointing at a file in the system temp folder that doesn't exist, so it reads
  `config/*.php` as usual. One test writes that file: the real config cached by `config:cache`, plus
  `Tests\Fixtures\FakeOrderRule` in `discounts.rules`. That is the one line a developer would add. The
  rule then appears in the quote, on the screen and in the placed order. Deleting the file removes it again.
  Neither `config/discounts.php` nor `bootstrap/cache/` is touched.

**Two details matter:**
- `php artisan serve` runs with `--no-reload`. Without it, `serve` drops `DB_DATABASE` from the PHP server
  it starts, and the suite would silently use the developer's database.
- Vite 8 refuses a second dev server for one project, so the suite's server runs with `--bypass-lock`. Its
  own port and its own API keep it apart from the developer's.

**Trade-offs:**
- The suite takes about three minutes. A real 30-second wait proves D-49, and each stateful test reseeds.
- It needs PHP and Node on the machine, like the apps themselves.
- It is one more package to install.
- It shares `storage/logs/laravel.log` with the developer's app, because Laravel's log path is fixed. Its
  lines are marked `e2e.INFO`, and the suite reads only what it wrote after its own offset.
- Chromium only. The app uses no browser-specific API beyond `crypto.randomUUID()`, and its absence is tested.
- One browser difference shows in the keyboard test: on macOS, ArrowDown on a closed `<select>` opens it
  instead of changing it, so the test chooses the customer by typing, as a macOS keyboard user would.


## D-52: Each figure is asserted once per layer
**Decision:** The Pest and Vitest suites prove each behaviour once per layer.
- **The reference cart** (28785, 11685 and 17100) is checked once in the engine (`DiscountEngineTest`) and
  once over HTTP. `PlaceOrderTest` checks the exact 201 together with the stored order, sub-order and
  discount rows, and `QuoteCartTest` checks the exact quote, plus "quote equals order".
- **Shared fixtures** live in `tests/Pest.php` instead of being copied into each file: `createVendors()`,
  `productWithOffers()`, `referenceCatalogue()` and `referencePayload()`.
- **These tests were removed, because they only restated something:**
  - `OrderFactoryTest`, which tested the test factories rather than the app. Every Feature test that
    builds an order through them would fail if they broke.
  - the "identifies itself" tests in the three rule tests. Each rule's `rule_key` and `scope` are asserted
    in every engine and order test that uses it.
  - `NotifyVendorJob`'s `tries` and `backoff` constants. That the job is queued is proven by
    `Queue::assertPushed`.
  - the `price_changed_at` immutable cast, which is Laravel's own behaviour
  - the quote's "order-only keys left out" test, which `assertExactJson` already proves
  - the engine's "never negative" test, which the two clamp tests already prove
  - two `VendorGrouper` sum checks, which the own-lines test and the per-vendor totals test already prove
  - a frontend pending-state test, merged into the test that has the same setup

**Context:** A review against `ASSIGNMENT.md` found the suite sound: hand-worked figures, tie-breaks built
so that only the intended rule explains the result, and role-based queries. It also found it redundant. The
reference cart was asserted about eight times in the backend, three of them in overlapping `PlaceOrderTest`
cases. Five files carried their own copy of the vendor fixture. The brief asks for tests of four things:
grouping, lowest price, discounts and dispatch. Repetition makes those four harder for a reviewer to find.

**Worked example:** the USB-C line's stored discounts (category 1200 and loyalty 540) used to be asserted
twice in `PlaceOrderTest`, once from the database and once in the exact 201. Its totals (12000, 1740 and
10260) were asserted three times there. Now one test, "places the reference cart", asserts the 201 and the
stored rows together. The engine's own reference-cart tests are unchanged.

**Precedent:** the test pyramid (Fowler, Cohn): push detail down to the unit layer, and keep the layers
above to what only they can see. Laravel's own skeleton puts shared Pest helpers in `tests/Pest.php`.

**Options considered:**
| Option | Verdict |
|---|---|
| **Remove the duplicates, keep every required item in `50-testing.md` (chosen)** | Fewer tests, same coverage of the brief |
| Leave the suite as it was | Correct, but harder to review, and the fixtures could drift apart |
| Also cut the API specs in `e2e/` that repeat Pest over HTTP | Deferred: they run against the real stack and `APP_DEBUG=false`, so the overlap is partial. It is a separate decision about D-51 |
