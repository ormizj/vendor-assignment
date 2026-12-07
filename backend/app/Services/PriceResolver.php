<?php

declare(strict_types=1);

namespace App\Services;

use App\Data\CartInput;
use App\Data\CartLine;
use App\Data\PricedLine;
use App\Models\VendorOffer;
use Illuminate\Validation\ValidationException;

/**
 * Prices each cart line at its cheapest offer. A price tie goes to the offer that reached that price first,
 * decided in SQL by the cheapestFirst scope (ASSESSMENTS.md D-35), the same scope the product catalogue
 * uses.
 */
final class PriceResolver
{
    public const string NO_OFFER_MESSAGE = 'The product has no available offer.';

    /**
     * @return list<PricedLine> one per cart line, in cart order
     *
     * @throws ValidationException when a product lost its last offer after validation
     */
    public function resolve(CartInput $cart): array
    {
        $productIds = array_map(fn (CartLine $line): int => $line->productId, $cart->lines);

        // One query for every offer on the cart's products; the first offer per product is the best.
        $bestOffers = VendorOffer::query()
            ->whereIn('product_id', $productIds)
            ->with(['product.category', 'vendor'])
            ->cheapestFirst()
            ->get()
            ->unique('product_id')
            ->keyBy('product_id');

        $priced = [];

        foreach ($cart->lines as $index => $line) {
            $offer = $bestOffers->get($line->productId);

            if ($offer === null) {
                throw ValidationException::withMessages(["items.{$index}.product_id" => self::NO_OFFER_MESSAGE]);
            }

            $priced[] = new PricedLine(
                productId: $offer->product->id,
                productName: $offer->product->name,
                categorySlug: $offer->product->category->slug,
                categoryName: $offer->product->category->name,
                vendorId: $offer->vendor->id,
                vendorName: $offer->vendor->name,
                quantity: $line->quantity,
                unitPrice: $offer->price,
            );
        }

        return $priced;
    }
}
