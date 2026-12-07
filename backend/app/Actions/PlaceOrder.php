<?php

declare(strict_types=1);

namespace App\Actions;

use App\Data\CartInput;
use App\Models\Order;
use App\Services\OrderPlacer;

/**
 * Places an order: quote the cart against live offers (never trusting client prices, D-17), persist it,
 * then read it back with everything OrderResource renders.
 */
final readonly class PlaceOrder
{
    public function __construct(
        private QuoteCart $quoteCart,
        private OrderPlacer $orderPlacer,
    ) {}

    public function handle(CartInput $cart): Order
    {
        $order = $this->orderPlacer->place($this->quoteCart->handle($cart));

        // Read back what was committed, so the response shows the stored snapshots.
        return Order::query()->withDetails()->findOrFail($order->id);
    }
}
