<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Discounts\AppliedDiscount;
use App\Models\OrderItemDiscount;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One applied discount: which rule, why (label), at which stage (scope) and how much (cents). Renders a
 * quote's AppliedDiscount or an order's stored OrderItemDiscount with the same keys.
 *
 * @property-read AppliedDiscount|OrderItemDiscount $resource
 */
class AppliedDiscountResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $discount = $this->resource instanceof OrderItemDiscount
            ? AppliedDiscount::fromModel($this->resource)
            : $this->resource;

        return [
            'rule_key' => $discount->ruleKey,
            'label' => $discount->label,
            'scope' => $discount->scope->value,
            'amount' => $discount->amount,
        ];
    }
}
