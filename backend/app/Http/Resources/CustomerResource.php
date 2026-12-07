<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\Customer;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A customer for the picker. is_loyal is shown here only; a quote or order records the discounts instead.
 *
 * @property-read Customer $resource
 */
class CustomerResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $customer = $this->resource;

        return [
            'id' => $customer->id,
            'name' => $customer->name,
            'orders_count' => $customer->orders_count,
            'is_loyal' => $customer->is_loyal,
        ];
    }
}
