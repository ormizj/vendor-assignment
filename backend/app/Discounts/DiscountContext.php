<?php

declare(strict_types=1);

namespace App\Discounts;

use App\Data\PricedLine;
use App\Models\Customer;

/**
 * What a rule may look at. The customer is loaded with withCount('orders') before the order exists.
 */
final readonly class DiscountContext
{
    public function __construct(
        public Customer $customer,
        /** The cents the rule applies to: the line subtotal, or the order subtotal after line discounts. */
        public int $base,
        /** Set for Line rules, null for Order rules. */
        public ?PricedLine $line,
    ) {}
}
