<?php

declare(strict_types=1);

namespace App\Data;

use App\Models\Order;

/**
 * What POST /api/orders produced: a new order, or the order an earlier request with the same
 * Idempotency-Key placed (ASSESSMENTS.md D-38).
 */
final readonly class PlacedOrder
{
    public function __construct(
        public Order $order,
        /** True when the order was placed by an earlier request and is only being returned again. */
        public bool $replayed,
    ) {}
}
