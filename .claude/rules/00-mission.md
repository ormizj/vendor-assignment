# Mission

This repository is a graded take-home assignment: a multi-vendor order-processing API in Laravel with a React
SPA, described in `ASSIGNMENT.md`. Reviewers read the code, the tests, the commit history and
`ASSESSMENTS.md`. Write everything for that reader.

## Scope
- Every feature traces to a numbered requirement in `ASSIGNMENT.md`, including the bonus items. Don't build
  anything that doesn't: no auth, admin panel, payments or i18n.
- If a requirement is ambiguous, pick the most standard real-world interpretation and record it in
  `ASSESSMENTS.md`. Don't guess silently.

## Priorities, in order
1. **Correctness.** Money, grouping and discount totals are exact.
2. **Clarity.** Idiomatic Laravel and React that a reviewer recognises immediately. Prefer boring framework
   features over clever abstractions.
3. **Tests** that prove the requirements (see `50-testing.md`).
4. **Polish.**

## Non-negotiables
- **Pricing and discounts are calculated only on the backend.** The frontend displays the values the server
  calculated. It never recalculates a price, a discount or a total.
- **Nothing counts as done until the checks in `80-workflow.md` pass.** If a check was skipped or failed, say
  so plainly.
- **Every new architectural or behavioural choice adds or updates an entry in `ASSESSMENTS.md`, in the same
  commit.** Include the real-world or industry precedent where one exists, and the alternatives rejected.
- **When a policy choice is unclear** (for example pricing, discounts or data shape), present the options to
  the user with a worked numeric example before deciding. Don't just pick one.
