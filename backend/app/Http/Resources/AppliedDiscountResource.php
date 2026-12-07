<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Discounts\AppliedDiscount;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One applied discount: which rule, why (label), at which stage (scope) and how much (cents).
 *
 * @property-read AppliedDiscount $resource
 */
class AppliedDiscountResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $discount = $this->resource;

        return [
            'rule_key' => $discount->ruleKey,
            'label' => $discount->label,
            'scope' => $discount->scope->value,
            'amount' => $discount->amount,
        ];
    }
}
