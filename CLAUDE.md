# CLAUDE.md

This repo is a graded take-home assignment: multi-vendor order processing with a dynamic pricing and
discount engine. It has a Laravel API (`backend/`) and a React + TypeScript SPA (`frontend/`). The full brief
is in `ASSIGNMENT.md`, and every design decision is recorded in `ASSESSMENTS.md`. How the backend works end
to end (the lifecycle, the schema, the pipeline and the response shape) is in `docs/BACKEND-ARCHITECTURE.md`;
read it before any backend work.

## Read before working
The detailed standards live in `.claude/rules/`. Do not duplicate them here. If a rule is wrong, fix the
rule.

| Rule file | Loaded | Covers |
|---|---|---|
| `00-mission.md` | always | Scope, priorities, non-negotiables |
| `10-architecture.md` | always | Layout, money handling, domain pipeline |
| `70-api-contract.md` | always | Endpoints, JSON conventions, errors |
| `80-workflow.md` | always | Definition of done, commits, docs |
| `20-laravel.md` | `backend/**` | PHP and Laravel conventions, queries, schema |
| `30-discount-engine.md` | discount files | Rule contract, two-stage stacking, loyalty, reference cart |
| `40-jobs-queue.md` | jobs and services | `NotifyVendorJob`, dispatch after commit, logging |
| `50-testing.md` | test files | Pest and Vitest coverage requirements |
| `60-react.md` | `frontend/**` | Structure, API client, state, UX states |

Some rules load only when you touch matching files. **When planning work in an area, read its rule files
first,** even before you've opened a file there.

## Key decisions
The reasoning behind each decision is in `ASSESSMENTS.md`.

- **Money:** integer cents everywhere, and percentages in basis points. The backend calculates every price
  and discount. The frontend only displays them, through `POST /api/cart/quote`.
- **Lowest offer per product:** a tie goes to the offer that reached that price first (price-time
  priority), and identical times go to the lowest vendor id.
- **Discounts:**
  - Line rules (quantity, category) compete, and the best one wins.
  - Order rules (loyalty) then apply to the discounted subtotal and are allocated pro-rata to the lines and
    vendor sub-orders (largest-remainder method).
- **Discount rules are registered in configuration:** `config/discounts.php`, tagged and resolved by
  `DiscountServiceProvider`. To add a rule, write one class and add one config line.
- **Loyalty:** defined only by the `Customer::is_loyal` accessor (currently 3 or more orders).
- **Orders:** one order, one sub-order per vendor, and price snapshots on the items, all in one transaction.
  `NotifyVendorJob` runs per sub-order after commit and logs to `storage/logs/laravel.log`.
- **Idempotency:** `POST /api/orders` takes an optional `Idempotency-Key`. A repeat with the same cart
  replays the first order; the same key with a different cart is a 422.

## Commands
| | Backend (`cd backend`) | Frontend (`cd frontend`) | End to end (`cd e2e`) |
|---|---|---|---|
| Install | `composer install && cp .env.example .env && php artisan key:generate` | `npm install` | `npm install && npx playwright install chromium` |
| DB | `touch database/database.sqlite && php artisan migrate:fresh --seed` | — | its own `e2e.sqlite`, seeded by `npm test` |
| Run | `php artisan serve` · `php artisan queue:work` | `npm run dev` | starts its own stack on `:8100` and `:5180` |
| Test | `php artisan test` | `npm test -- --run` | `npm test` (`--grep @D-38` for one decision) |
| Quality | `vendor/bin/pint --test` · `vendor/bin/phpstan analyse --memory-limit=1G` | `npm run lint` (ESLint and Prettier) · `npm run typecheck` · `npm run build` | `npm run lint` (Prettier) · `npm run typecheck` |

PHP 8.4 and Composer come from php.new (`~/.config/herd-lite/bin`); add that directory to `PATH` if a
shell can't find `php`. The backend is implemented (Laravel 13, Pest, SQLite). The frontend is a Vite 8,
React 19 and TypeScript app tested with Vitest; it needs Node 22.22.2+, 24.15+ or 26+ (D-42). The
Playwright suite in `e2e/` runs both apps end to end on an isolated stack (D-51); `e2e/README.md` maps
its tags to the brief and the decisions. Keep this table
and `README.md` in step with the real scripts.

## Agents
The subagents are in `.claude/agents/`. The reasoning behind the roster is in `ASSESSMENTS.md` D-12.

| Agent | Kind | Delegate when |
|---|---|---|
| `backend-builder` | writes `backend/` | a well-scoped backend task, run in parallel with `frontend-builder` once the contract is fixed |
| `frontend-builder` | writes `frontend/` | a well-scoped frontend task |
| `test-author` | writes tests | a feature needs its required coverage. Tests are written from the spec, not from the code |
| `checks-runner` | runs checks | after any code change, before saying "done" or committing |
| `e2e-smoke` | browser + log | after any UI change: Playwright flow plus `NotifyVendorJob` log lines |
| `money-auditor` | read-only | pricing, discount, total or money-display code changed |
| `contract-sync` | read-only | an endpoint, FormRequest, Resource or `api/types.ts` changed |
| `conventions-reviewer` | read-only | a feature is implemented, before committing it |
| `requirements-auditor` | read-only | at milestones and before submission |

**Usual sequence:**
1. Build.
2. Run `checks-runner`, then `e2e-smoke` if the UI changed.
3. Run the relevant reviewers in parallel.
4. Run `/commit`.

Agents never commit, and never decide policy. An agent's `DECISION NEEDED` block goes to the user, following
the policy-choice agreement below.

## Working agreements
- **Done means checks were run,** following `80-workflow.md`, and you report the real output. For UI
  changes, also smoke-test the flow with the Playwright MCP.
- **For an unclear policy choice,** present the industry precedent and a worked numeric example, recommend
  an option, then log the outcome in `ASSESSMENTS.md` in the same commit.
- **Commits:** atomic Conventional Commits with explicit pathspecs. Use `/commit` to split accumulated work.
  `.claude/`, `.mcp.json`, `CLAUDE.md` and `ASSESSMENTS.md` are committed on purpose.
- **Scope:** don't build anything that doesn't trace to `ASSIGNMENT.md`.
