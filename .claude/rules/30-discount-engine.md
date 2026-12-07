---
paths:
  - "backend/app/Discounts/**"
  - "backend/app/Providers/DiscountServiceProvider.php"
  - "backend/config/discounts.php"
  - "backend/app/Models/Customer.php"
  - "backend/tests/**/*Discount*"
  - "backend/tests/**/Orders/**"
---

# Discount engine

## Contract
- `DiscountRuleInterface` declares:
  - `key(): string`, a stable identifier such as `category`
  - `scope(): DiscountScope`, either `DiscountScope::Line` or `DiscountScope::Order`
  - `apply(DiscountContext $context): ?AppliedDiscount` (`rule_key`, `label`, `scope`, `amount` in cents),
    where `null` means the rule doesn't apply
- `DiscountContext` is a readonly DTO: `Customer $customer`, `int $base` (the cents the rule applies to),
  and `?PricedLine $line`, which is set for `Line` rules and `null` for `Order` rules (ASSESSMENTS.md D-16).
  Every rule implements `DiscountRuleInterface` directly.
- Return a result object, never a bare number, so the API and UI can explain *why* a discount applied
  (for example "Electronics −10%").
- Rules are **pure**: no database writes, no side effects, no `now()` without injection. The same input
  always gives the same output.

## Required rules
| Rule | Scope | Condition (from config) |
|---|---|---|
| `QuantityThresholdDiscountRule` | Line | line quantity is at or above a threshold; the highest tier met applies |
| `CategoryDiscountRule` | Line | the product's category appears in the category → basis points map |
| `LoyaltyCustomerDiscountRule` | Order | `$customer->is_loyal` is true |

## Dynamic resolution (assignment backend requirement 7)
- `DiscountServiceProvider` reads the rule classes from `config('discounts.rules')`, **tags** them as
  `discount.rules`, and builds `DiscountEngine` with `$app->tagged('discount.rules')`.
- **Adding a rule = one new class plus one config line.** It needs zero edits to `DiscountEngine`,
  `OrderPlacer` or any controller. If a change breaks this, the design is wrong; fix the design.

## Stacking policy: industry two-stage model
The policy is enforced **only in `DiscountEngine`**. Rules never know about each other.

1. **Stage 1, line rules:** for each line, evaluate every `Line` rule. **The best single discount wins.**
   Line discounts never stack with each other. On equal amounts, the rule listed earlier in
   `config('discounts.rules')` wins (D-19).
2. **Stage 2, order rules:** calculate each `Order` rule on the order subtotal **after stage 1**. **The best
   single order discount wins**, with the same config-order tie-break; order discounts never stack with
   each other (D-22). Then **allocate the amount pro-rata** to the lines by their post-stage-1 value, and
   through the lines to the vendor sub-orders.
   - Use the **largest-remainder method**: floor each share, then give the leftover cents one at a time to
     the lines with the largest remainders. Break ties by line order.
   - The allocated amounts must add up **exactly** to the order discount.
3. A line total never goes below 0. In both stages each amount is **capped at its base before the rules
   compete**, so they compete on what the customer actually saves (D-25).
4. A discount that rounds to **0¢** (`Money::percentOf` rounds to the nearest cent, half up, with no
   minimum, D-24) is not recorded and can't win a tie (D-25).

This follows the Shopify model (discount classes, with `discount_allocations` on each line) and Magento's
rule priority. The full reasoning is in ASSESSMENTS.md D-06.

## Reference example (must stay true; it is a feature test)
The customer is loyal. The config is: quantity of 10 or more gets 5% (500 bp), Electronics gets 10%
(1000 bp), and loyalty gets 5% (500 bp).

| Line | Vendor | Subtotal | Stage 1 (best line rule) | Loyalty share | Final |
|---|---|---|---|---|---|
| 12 × USB-C, Electronics | A | 12000 | category −1200 → 10800 | −540 | 10260 |
| 2 × Headphones, Electronics | B | 20000 | category −2000 → 18000 | −900 | 17100 |
| 3 × Notebook, Stationery | A | 1500 | — → 1500 | −75 | 1425 |

The order total is **28785**: Vendor A **11685**, Vendor B **17100**. Loyalty is 5% of 30300 = 1515.

## Loyalty definition
- The rule **never decides who is loyal**. It reads `$customer->is_loyal`, an Eloquent accessor
  (`Attribute::make`) on `Customer`.
- Current definition: `orders_count >= config('discounts.loyalty.min_orders')`, which is 3. Load the count
  with `withCount('orders')`, never by lazy loading.
- Only **prior** orders count. The customer is loaded before the order transaction, so the order being
  placed never counts towards its own discount (D-18).
- Changing what "loyal" means (spend, a tier, a flag) touches **only the accessor**.

## Persistence
- Store each applied discount per order item: `rule_key`, `label`, `scope` and `amount`. That way every
  sub-order carries its own exact totals, and the API can show what was applied and why.
