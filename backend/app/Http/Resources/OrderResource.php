<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountSummary;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\OrderItemDiscount;
use App\Models\SubOrder;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A placed order: the quote's shape plus the keys that need persisted rows (id, placed_at, and each
 * sub-order's id and status). Every amount is read from the stored snapshots. Needs the relations
 * loaded by Order::withDetails(); strict mode throws if one is missing.
 *
 * @property-read Order $resource
 */
class OrderResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $order = $this->resource;

        $itemDiscounts = $order->subOrders
            ->flatMap(fn (SubOrder $subOrder) => $subOrder->items)
            ->flatMap(fn (OrderItem $item) => $item->discounts)
            ->map(fn (OrderItemDiscount $discount): AppliedDiscount => AppliedDiscount::fromModel($discount));

        return [
            'id' => $order->id,
            'placed_at' => $order->created_at?->toIso8601ZuluString(),
            'customer' => ['id' => $order->customer->id, 'name' => $order->customer->name],
            'currency' => $order->currency,
            'subtotal' => $order->subtotal,
            'discount_total' => $order->discount_total,
            'total' => $order->total,
            'discounts' => AppliedDiscountResource::collection(DiscountSummary::of($itemDiscounts)),
            'sub_orders' => SubOrderResource::collection($order->subOrders),
        ];
    }
}
