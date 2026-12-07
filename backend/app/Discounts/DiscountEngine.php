<?php

declare(strict_types=1);

namespace App\Discounts;

use App\Data\PricedLine;
use App\Data\QuotedLine;
use App\Enums\DiscountScope;
use App\Models\Customer;
use App\Support\Money;

/**
 * The only place the stacking policy lives (ASSESSMENTS.md D-06, D-19, D-22):
 *
 * 1. Line rules compete per line; the largest discount wins, capped at the line subtotal.
 * 2. Order rules compete on the order subtotal after stage 1; the largest wins, capped at that
 *    subtotal, and is allocated to the lines pro-rata by their post-stage-1 value (largest remainder).
 *
 * In both stages each amount is capped before the comparison, equal amounts go to the rule listed
 * earlier in config('discounts.rules'), and a 0-cent result is never recorded (D-24, D-25).
 */
final class DiscountEngine
{
    /**
     * @param  iterable<DiscountRuleInterface>  $rules  in priority order; the lazy generator from tagged()
     */
    public function __construct(
        private readonly iterable $rules,
    ) {}

    /**
     * @param  list<PricedLine>  $lines
     * @return list<QuotedLine> in the same order as $lines
     */
    public function apply(array $lines, Customer $customer): array
    {
        $lineRules = [];
        $orderRules = [];

        foreach ($this->rules as $rule) {
            if ($rule->scope() === DiscountScope::Line) {
                $lineRules[] = $rule;
            } else {
                $orderRules[] = $rule;
            }
        }

        // Stage 1: the best line rule per line.
        $lineDiscounts = [];
        $valuesAfterLineDiscounts = [];

        foreach ($lines as $line) {
            $discount = $this->best($lineRules, new DiscountContext($customer, $line->subtotal, $line), $line->subtotal);
            $lineDiscounts[] = $discount;
            $valuesAfterLineDiscounts[] = $line->subtotal - ($discount === null ? 0 : $discount->amount);
        }

        // Stage 2: the best order rule on what is left, split across the lines.
        $orderBase = array_sum($valuesAfterLineDiscounts);
        $orderDiscount = $this->best($orderRules, new DiscountContext($customer, $orderBase, null), $orderBase);
        $shares = $orderDiscount === null
            ? array_fill(0, count($lines), 0)
            : Money::allocate($orderDiscount->amount, $valuesAfterLineDiscounts);

        $quoted = [];

        foreach ($lines as $index => $line) {
            $discounts = [];

            if ($lineDiscounts[$index] !== null) {
                $discounts[] = $lineDiscounts[$index];
            }

            if ($orderDiscount !== null && $shares[$index] > 0) {
                $discounts[] = $orderDiscount->withAmount($shares[$index]);
            }

            $quoted[] = new QuotedLine($line, $discounts);
        }

        return $quoted;
    }

    /**
     * The largest discount any of $rules gives, each first capped at $cap so rules compete on what the
     * customer actually saves; on a tie the earlier rule wins (D-25). A discount of 0 cents, including
     * one that rounded to 0, is not a discount and is never recorded (D-24, D-25).
     *
     * @param  list<DiscountRuleInterface>  $rules
     */
    private function best(array $rules, DiscountContext $context, int $cap): ?AppliedDiscount
    {
        $best = null;

        foreach ($rules as $rule) {
            $discount = $rule->apply($context);

            if ($discount === null) {
                continue;
            }

            if ($discount->amount > $cap) {
                $discount = $discount->withAmount($cap);
            }

            if ($discount->amount > 0 && ($best === null || $discount->amount > $best->amount)) {
                $best = $discount;
            }
        }

        return $best;
    }
}
