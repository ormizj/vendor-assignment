<?php

declare(strict_types=1);

use App\Models\Order;
use App\Models\OrderItem;
use App\Models\SubOrder;

describe('Order factories', function () {
    it('creates an order with one sub-order and one item whose totals match the order', function () {
        $order = Order::factory()->create()->load('subOrders.items');

        expect($order->subOrders)->toHaveCount(1);

        $subOrder = $order->subOrders->first();
        $item = $subOrder?->items->first();

        expect($subOrder?->items)->toHaveCount(1)
            ->and($subOrder?->total)->toBe($order->total)
            ->and($item?->line_total)->toBe($order->total)
            ->and($item?->vendor_id)->toBe($subOrder?->vendor_id);
    });

    it('leaves exactly one sub-order on the order when a sub-order is created on its own', function () {
        $subOrder = SubOrder::factory()->create();

        expect(SubOrder::query()->where('order_id', $subOrder->order_id)->count())->toBe(1);
    });

    it('gives an item the vendor of its sub-order', function () {
        $item = OrderItem::factory()->create()->load('subOrder');

        expect($item->vendor_id)->toBe($item->subOrder->vendor_id)
            ->and(SubOrder::query()->where('order_id', $item->subOrder->order_id)->count())->toBe(1);
    });
});
