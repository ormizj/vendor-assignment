<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A catalogue product with its best offer, or null when nobody sells it (it can't be ordered).
 *
 * @property-read Product $resource
 */
class ProductResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $product = $this->resource;
        $offer = $product->bestOffer;

        return [
            'id' => $product->id,
            'name' => $product->name,
            'category' => [
                'slug' => $product->category->slug,
                'name' => $product->category->name,
            ],
            'best_offer' => $offer === null ? null : [
                'vendor' => [
                    'id' => $offer->vendor->id,
                    'name' => $offer->vendor->name,
                ],
                'unit_price' => $offer->price,
            ],
        ];
    }
}
