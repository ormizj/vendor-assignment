<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Data\QuotedLine;
use App\Discounts\AppliedDiscount;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One line of a quote or an order. Money is integer cents.
 *
 * @property-read QuotedLine $resource
 */
class OrderItemResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $quoted = $this->resource;
        $line = $quoted->line;

        return self::shape(
            productId: $line->productId,
            productName: $line->productName,
            categorySlug: $line->categorySlug,
            categoryName: $line->categoryName,
            quantity: $line->quantity,
            unitPrice: $line->unitPrice,
            lineSubtotal: $line->subtotal,
            discountTotal: $quoted->discountTotal,
            lineTotal: $quoted->total,
            discounts: $quoted->discounts,
        );
    }

    /**
     * The one list of item keys, shared by the quote and the placed order (70-api-contract.md).
     *
     * @param  list<AppliedDiscount>  $discounts
     * @return array<string, mixed>
     */
    protected static function shape(
        int $productId,
        string $productName,
        string $categorySlug,
        string $categoryName,
        int $quantity,
        int $unitPrice,
        int $lineSubtotal,
        int $discountTotal,
        int $lineTotal,
        array $discounts,
    ): array {
        return [
            'product' => [
                'id' => $productId,
                'name' => $productName,
                'category' => ['slug' => $categorySlug, 'name' => $categoryName],
            ],
            'quantity' => $quantity,
            'unit_price' => $unitPrice,
            'line_subtotal' => $lineSubtotal,
            'discount_total' => $discountTotal,
            'line_total' => $lineTotal,
            'discounts' => AppliedDiscountResource::collection($discounts),
        ];
    }
}
