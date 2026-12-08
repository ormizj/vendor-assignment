# End-to-end tests

These tests drive the real application with Playwright. A real browser runs the SPA, which goes through the
Vite proxy to the Laravel API, its SQLite database and the database queue, and the tests read the vendor
notifications from `backend/storage/logs/laravel.log`. Pest and Vitest each mock one side of that chain;
this suite runs the whole chain. The reasoning is in [`ASSESSMENTS.md`](../ASSESSMENTS.md) D-51.

## Running it

You need the backend and the frontend installed (see the root [`README.md`](../README.md)). Nothing needs to
be running.

```sh
cd e2e
npm install
npx playwright install chromium
npm test                       # the whole suite, about 3 minutes
npx playwright test --grep @D-38   # only what proves one decision, or one requirement (@A-FE5)
npm run report                 # the HTML report of the last run, with a trace for each failure
npm run typecheck
npm run lint                   # Prettier --check
```

`npm test` starts its own stack and stops it afterwards. It never touches the servers or the database you
develop with:

|                         | The suite's own                                                           | Yours, untouched  |
| ----------------------- | ------------------------------------------------------------------------- | ----------------- |
| API                     | `127.0.0.1:8100`, `php artisan serve --no-reload`                         | `:8000`           |
| SPA                     | `localhost:5180`, Vite with `API_PROXY_TARGET=http://127.0.0.1:8100`      | `:5173`           |
| Database                | `backend/database/e2e.sqlite`, freshly migrated and seeded                | `database.sqlite` |
| `APP_ENV` / `APP_DEBUG` | `e2e` / `false`, so errors look as they would in production               | `local` / `true`  |
| Queue                   | `database`. A test runs `php artisan queue:work --stop-when-empty` itself | —                 |
| Log lines               | `e2e.INFO: Vendor notified of sub-order …` in the shared `laravel.log`    | `local.INFO: …`   |

PHP comes from `~/.config/herd-lite/bin` (php.new) or your `PATH`.

## How the tests are written

- **Real backend first.** A test uses `page.route` only for a state the seeded app can't produce:
  - a slow response, to see a loading state
  - a server error, a lost connection or a timeout
  - a deliberately inconsistent quote, to prove the UI never adds anything up
- **Out-of-band changes go through Eloquent.** A price change, a rename, or an offer taken away is made with
  `php artisan tinker` (`support/backend.ts`), so the model observer that restarts an offer's clock still
  runs.
- **One worker, and a reseed whenever a test depends on state.** Every placed order changes a customer's
  order count, and so their loyalty. Reseeding takes about 0.15 s.
- **Roles and labels, never CSS classes,** for every locator (`support/ui.ts`). The labels use the app's
  own characters: `−` (U+2212) and `…` (U+2026).
- **The figures to expect are worked out by hand** in `support/seed.ts`, from the seed and
  `config/discounts.php`. They are never read back from the API under test. Screens are compared with the
  server's response through a separate USD formatter.
- **Clean console.** Any console error or warning, or any uncaught exception, fails a test. A test that
  provokes a failed request opts out of that check with `allowConsoleErrors`.
- **Tagged with what they prove:** `@A-FE1` to `@A-FE6` and `@A-BE1` to `@A-BE7` for the numbered items in
  `ASSIGNMENT.md`, `@A-BONUS-*` for its bonus items, and `@D-NN` for each decision.

| Folder       | What it covers                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/api/` | The HTTP contract: catalogue, quote, orders, validation, idempotency, notifications and the queue, price changes, and errors                                                               |
| `tests/ui/`  | The screens: shop, cart, customer picker, review, checkout, order page, a discount rule added through config, and `journey.spec.ts`, the whole assignment in one run (start reading there) |
| `support/`   | The stack's environment, artisan and log helpers, the typed API client, the seed facts and the page object                                                                                 |

## Traceability: ASSIGNMENT.md

| Requirement                                                | Tag                  | Where                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lowest price per product                                   | `@A-BE2`             | catalogue, quote, orders, price-changes, journey                                                                                                                                                                                                               |
| Group by vendor into sub-orders                            | `@A-BE4`             | quote, orders, review, journey                                                                                                                                                                                                                                 |
| Backend 5: `NotifyVendorJob` per sub-order                 | `@A-BE5`             | notifications, order-page, journey                                                                                                                                                                                                                             |
| Backend 6: the notification logged to `laravel.log`        | `@A-BE6`             | notifications, journey                                                                                                                                                                                                                                         |
| Discount engine: quantity and category                     | `@A-BONUS-DISCOUNTS` | quote, cart, journey                                                                                                                                                                                                                                           |
| `LoyaltyCustomerDiscountRule`                              | `@A-BONUS-LOYALTY`   | orders, journey                                                                                                                                                                                                                                                |
| Backend 1: accept a cart                                   | `@A-BE1`             | quote, orders, journey                                                                                                                                                                                                                                         |
| Backend 3: apply discount rules                            | `@A-BE3`             | quote, orders, journey                                                                                                                                                                                                                                         |
| Backend 7: rules bound and resolved dynamically            | `@A-BE7`             | discount-rules: a rule added only to the config reaches the quote, the screen and the placed order, and leaves when the line is removed. Pest `DiscountRegistrationTest` covers the tagging itself                                                             |
| Bonus: `DiscountRuleInterface`, rules resolved dynamically | `@A-BE7`, `@D-16`    | discount-rules, with Pest `tests/Fixtures/FakeOrderRule.php` as the added rule                                                                                                                                                                                 |
| Bonus: grouping, lowest price, discounts and job tests     | `@A-BONUS-TESTS`     | orders, notifications. The main proof is Pest `tests/Feature/Orders/PlaceOrderTest.php`: "creates one sub-order per vendor…", "stores the lowest offer on each item…", "stores each applied discount on its item", "queues one NotifyVendorJob per sub-order…" |
| Frontend 1: products                                       | `@A-FE1`             | shop, catalogue, journey                                                                                                                                                                                                                                       |
| Frontend 2: cart and quantities                            | `@A-FE2`             | cart, journey                                                                                                                                                                                                                                                  |
| Frontend 3: vendor, price and discounts                    | `@A-FE3`             | cart, review, customer-picker, journey                                                                                                                                                                                                                         |
| Frontend 4: review before submitting                       | `@A-FE4`             | review, journey                                                                                                                                                                                                                                                |
| Frontend 5: submit through the API                         | `@A-FE5`             | checkout, idempotency, journey                                                                                                                                                                                                                                 |
| Frontend 6: the order and its sub-orders                   | `@A-FE6`             | order-page, checkout, journey                                                                                                                                                                                                                                  |
| Loading and error states                                   | `@D-47`, `@D-48`     | every UI spec                                                                                                                                                                                                                                                  |

## Traceability: ASSESSMENTS.md

| Decision                                                                                                     | Specs                                               |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| D-02 cents                                                                                                   | catalogue, quote                                    |
| D-03, D-35 lowest offer, price-time tie-break                                                                | catalogue, price-changes                            |
| D-04, D-29 snapshots                                                                                         | orders, price-changes, notifications                |
| D-05, D-06, D-19, D-24, D-31 the configured rules (one class plus one config line), their rates and stacking | quote, discount-rules                               |
| D-16 one `apply(DiscountContext)` contract: a third rule class is applied like the others                    | discount-rules                                      |
| D-07, D-18 loyalty                                                                                           | catalogue, orders, customer-picker, journey         |
| D-08 one job per sub-order, run by the worker, logged once even if delivered twice                           | notifications, order-page                           |
| D-09 quote endpoint, no client-side math                                                                     | quote, orders, cart, review                         |
| D-13 health check                                                                                            | errors                                              |
| D-14 duplicate products                                                                                      | validation, cart                                    |
| D-17 priced at placement                                                                                     | orders, price-changes, idempotency, checkout        |
| D-20 vendor order                                                                                            | quote, orders                                       |
| D-21, D-28, D-34 cart limits                                                                                 | validation, cart, orders                            |
| D-23, D-33, D-40 response shape                                                                              | orders, quote, catalogue, errors                    |
| D-26 no offer                                                                                                | validation, catalogue, shop, cart, review, checkout |
| D-27, D-36 errors                                                                                            | errors, order-page, validation                      |
| D-30 same-origin proxy                                                                                       | shop                                                |
| D-32 winning offer                                                                                           | catalogue, shop                                     |
| D-37 strict JSON integers                                                                                    | validation                                          |
| D-38 Idempotency-Key                                                                                         | idempotency, checkout, notifications, quote         |
| D-39 seeded orders                                                                                           | orders, notifications, order-page                   |
| D-41 cart sent whole                                                                                         | cart, validation                                    |
| D-42 stale requests dropped                                                                                  | cart                                                |
| D-43 routes and history                                                                                      | shop, checkout, order-page, orders                  |
| D-44 live quote                                                                                              | cart, review                                        |
| D-45 saved cart                                                                                              | cart, checkout, customer-picker                     |
| D-46 customer picker                                                                                         | customer-picker, journey, checkout                  |
| D-47 where errors appear, locks                                                                              | cart, checkout, review, shop, order-page            |
| D-48 smaller conventions                                                                                     | shop, review, order-page, journey                   |
| D-49 30-second limit                                                                                         | checkout                                            |
| D-50 no stock limit                                                                                          | orders                                              |

**Not observable end to end,** and proved elsewhere:

- **Structure and tooling,** not behaviour: D-01, D-10, D-11, D-12, D-15, and D-51, the suite itself.
- **D-19 and D-22 rule ties:** the seeded config can't produce them. Covered by Pest `DiscountEngineTest`.
- **D-24 and D-25 sub-cent cases:** every seeded price is a multiple of 50¢. Covered by Pest `MoneyTest`
  and `DiscountEngineTest`.
- **D-08 retries and backoff:** covered by Pest `NotifyVendorJobTest`, which checks 3 tries and the 10 s then 60 s backoff.
- **D-08 jobs queued only after the commit:** from outside, the jobs and the order appear together. Covered by
  Pest `PlaceOrderTransactionTest` ("notifies each vendor once the order commits", "writes nothing and
  notifies no vendor when a later sub-order fails").
