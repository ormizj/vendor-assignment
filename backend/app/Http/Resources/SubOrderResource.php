<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Data\QuotedSubOrder;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The part of a quote or an order that one vendor fulfils. Money is integer cents.
 *
 * @property-read QuotedSubOrder $resource
 */
class SubOrderResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $subOrder = $this->resource;

        return self::shape(
            vendorId: $subOrder->vendorId,
            vendorName: $subOrder->vendorName,
            subtotal: $subOrder->subtotal,
            discountTotal: $subOrder->discountTotal,
            total: $subOrder->total,
            items: OrderItemResource::collection($subOrder->lines),
        );
    }

    /**
     * The one list of sub-order keys, shared by the quote and the placed order (70-api-contract.md).
     *
     * @return array<string, mixed>
     */
    protected static function shape(
        int $vendorId,
        string $vendorName,
        int $subtotal,
        int $discountTotal,
        int $total,
        JsonResource $items,
    ): array {
        return [
            'vendor' => ['id' => $vendorId, 'name' => $vendorName],
            'subtotal' => $subtotal,
            'discount_total' => $discountTotal,
            'total' => $total,
            'items' => $items,
        ];
    }
}
