<?php

declare(strict_types=1);

namespace App\Discounts;

/**
 * The order-level summary of applied discounts: one entry per rule key and label, with the amounts
 * summed, in the order each first appears. Used by both the quote and the placed order.
 */
final class DiscountSummary
{
    /**
     * @param  iterable<AppliedDiscount>  $discounts
     * @return list<AppliedDiscount>
     */
    public static function of(iterable $discounts): array
    {
        $summary = [];

        foreach ($discounts as $discount) {
            $key = $discount->ruleKey."\0".$discount->label;
            $summary[$key] = isset($summary[$key])
                ? $summary[$key]->withAmount($summary[$key]->amount + $discount->amount)
                : $discount;
        }

        return array_values($summary);
    }
}
