<?php

declare(strict_types=1);

namespace App\Data;

use App\Discounts\AppliedDiscount;

/**
 * A priced line with the discounts the engine applied to it: at most one line discount, then its share
 * of the order discount. Money is integer cents.
 */
final readonly class QuotedLine
{
    public int $discountTotal;

    public int $total;

    /**
     * @param  list<AppliedDiscount>  $discounts
     */
    public function __construct(
        public PricedLine $line,
        public array $discounts,
    ) {
        $this->discountTotal = array_sum(array_map(fn (AppliedDiscount $discount): int => $discount->amount, $discounts));
        $this->total = $line->subtotal - $this->discountTotal;
    }
}
