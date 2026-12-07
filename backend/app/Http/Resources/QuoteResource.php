<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Data\Quote;
use App\Support\Money;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A priced cart that was not placed. It has the order's shape without the keys that need persisted rows
 * (id, placed_at, sub_orders[].id and sub_orders[].status), which are left out rather than sent as null.
 *
 * @property-read Quote $resource
 */
class QuoteResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $quote = $this->resource;

        return [
            'customer' => ['id' => $quote->customer->id, 'name' => $quote->customer->name],
            'currency' => Money::CURRENCY,
            'subtotal' => $quote->subtotal,
            'discount_total' => $quote->discountTotal,
            'total' => $quote->total,
            'discounts' => AppliedDiscountResource::collection($quote->discounts),
            'sub_orders' => SubOrderResource::collection($quote->subOrders),
        ];
    }
}
