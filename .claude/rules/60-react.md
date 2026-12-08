---
paths:
  - "frontend/**"
---

# React frontend

## Tooling
- Vite + React + **TypeScript with `strict: true`**. Never use `any` (use `unknown` and narrow it), and add
  no `@ts-ignore` without a comment explaining why.
- ESLint (including the react-hooks rules) and Prettier must be clean.
- Keep dependencies minimal. Add one only with a one-line reason in the commit body.

## Structure
```
src/
  api/          client.ts (the only place that calls fetch), types.ts (mirror the Laravel Resources)
  features/
    products/   product list, best-offer display
    cart/       cart state (reducer + context), cart view, quantity controls
    checkout/   customer picker, review step (calls /cart/quote), submit
    orders/     created-order view with vendor sub-orders
  components/   shared presentational pieces (Money, Spinner, ErrorMessage, OrderBreakdown, ...)
  lib/          formatMoney, useRequest (the one data-loading hook, D-42) and other helpers
```
- **Routes** (React Router, D-43): `/` shop, `/review`, `/orders/:orderId`. `App.tsx` holds the routes;
  `main.tsx` supplies `BrowserRouter`, and tests use `MemoryRouter`.

## Rules
- **All HTTP goes through `api/client.ts`.** It returns typed data and throws a typed `ApiError` that carries
  the Laravel `message` and `errors`. Components and hooks never call `fetch`.
- **Relative `/api` paths.** The client calls `/api/...` on its own origin. In development `vite.config.ts`
  proxies `/api` to `http://127.0.0.1:8000` (D-30), so there is no API base-URL variable and no CORS setup.
  The e2e suite overrides the proxy target with `API_PROXY_TARGET`, read only by the dev server (D-51);
  never add a `VITE_` API URL.
- **Never calculate money.** Prices, discounts and totals come from the API, through the quote endpoint for
  the review step and the order response afterwards. `formatMoney(cents, currency)` is the only money helper.
- **Cart state:** use a reducer with context. Its state is the API's request body plus `checkout_key`, saved
  to `localStorage` (D-45). Quantities are whole numbers from 1 to 9999. Removing an item is an explicit
  action, not quantity 0.
- **Every async view handles loading, error and empty states.** A failed request shows the message and,
  where it makes sense, a retry.
- **The submit button is disabled while the request is pending,** so the customer can't place an order
  twice, and so are the header's customer picker and the cart's Add, quantity and Remove controls (D-47).
  Show 422 validation errors next to the relevant line where possible.
- **Send an `Idempotency-Key` with the order.** The first submit of a cart makes one key with
  `crypto.randomUUID()` and keeps it as the cart's `checkout_key`. Every retry of that cart sends it, so
  retrying after a timeout or a network error can't place a second order (D-38). Any change to the cart or
  the customer clears the key, and so does a successful order. A failed submit's message is shown only
  while the cart still holds the key it was sent with (D-47). A cart that holds the key of an attempt that
  was never confirmed says so, with a link to the review (D-47). Placing an order gives up after 30
  seconds and is reported like a lost connection, with the same safe retry (D-49).
- **The review step** shows each line's selected vendor, unit price, applied discounts (with labels), line
  total, vendor grouping and grand total, all taken from the quote response.
- **After submitting,** show the created order: its id, totals, and each vendor sub-order with its items
  and status.
- **Accessibility and style:** use semantic HTML (`button`, `table`, `form`, `label`), keep everything
  keyboard-usable, and keep styling minimal and consistent. Function components and hooks only. Name files
  after their main export.
