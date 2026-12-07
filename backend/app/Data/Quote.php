<?php

declare(strict_types=1);

namespace App\Data;

use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountSummary;
use App\Models\Customer;

/**
 * A fully priced, discounted cart split by vendor: what POST /api/cart/quote returns, and what
 * OrderPlacer persists. Every total is the sum of its sub-orders, so order = Σ sub-orders = Σ lines
 * holds by construction. Money is integer cents.
 */
final readonly class Quote
{
    /**
     * @param  list<QuotedSubOrder>  $subOrders
     * @param  list<AppliedDiscount>  $discounts  summary grouped by rule key and label
     */
    private function __construct(
        public Customer $customer,
        public array $subOrders,
        public int $subtotal,
        public int $discountTotal,
        public int $total,
        public array $discounts,
    ) {}

    /**
     * @param  list<QuotedSubOrder>  $subOrders
     */
    public static function fromSubOrders(Customer $customer, array $subOrders): self
    {
        $lineDiscounts = [];

        foreach ($subOrders as $subOrder) {
            foreach ($subOrder->lines as $line) {
                array_push($lineDiscounts, ...$line->discounts);
            }
        }

        return new self(
            customer: $customer,
            subOrders: $subOrders,
            subtotal: array_sum(array_map(fn (QuotedSubOrder $subOrder): int => $subOrder->subtotal, $subOrders)),
            discountTotal: array_sum(array_map(fn (QuotedSubOrder $subOrder): int => $subOrder->discountTotal, $subOrders)),
            total: array_sum(array_map(fn (QuotedSubOrder $subOrder): int => $subOrder->total, $subOrders)),
            discounts: DiscountSummary::of($lineDiscounts),
        );
    }
}
