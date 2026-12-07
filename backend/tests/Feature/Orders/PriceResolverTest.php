<?php

declare(strict_types=1);

use App\Data\CartInput;
use App\Data\CartLine;
use App\Data\PricedLine;
use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use App\Services\PriceResolver;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Vendors with fixed ids 1..$count, so the last-resort tie-break by lowest vendor id is explicit. */
function resolverVendors(int $count): void
{
    for ($id = 1; $id <= $count; $id++) {
        Vendor::factory()->create(['id' => $id, 'name' => "Vendor {$id}"]);
    }
}

/**
 * @param  array<int, int>  $prices  vendor id => price in cents, inserted in this order
 * @param  array<int, CarbonInterface>  $changedAt  vendor id => when that vendor set its price (default: the factory's fixed time)
 */
function resolverProduct(array $prices, array $changedAt = []): Product
{
    $product = Product::factory()->create();

    foreach ($prices as $vendorId => $price) {
        $attributes = ['vendor_id' => $vendorId, 'price' => $price];

        if (isset($changedAt[$vendorId])) {
            $attributes['price_changed_at'] = $changedAt[$vendorId];
        }

        VendorOffer::factory()->for($product)->create($attributes);
    }

    return $product;
}

/** @param  list<array{int, int}>  $lines  [product id, quantity] */
function resolverCart(array $lines): CartInput
{
    return new CartInput(1, array_map(fn (array $line): CartLine => new CartLine($line[0], $line[1]), $lines));
}

describe('PriceResolver', function () {
    it('selects the cheapest offer per product', function () {
        resolverVendors(3);
        $product = resolverProduct([1 => 1000, 2 => 900, 3 => 1200]);

        $lines = (new PriceResolver)->resolve(resolverCart([[$product->id, 2]]));

        expect($lines[0]->vendorId)->toBe(2)
            ->and($lines[0]->unitPrice)->toBe(900)
            ->and($lines[0]->subtotal)->toBe(1800);
    });

    it('gives a price tie to the offer that reached the price first, even from the higher vendor id', function () {
        resolverVendors(3);
        // Vendor 1 has the lower id and is inserted first, but matched 500 a day after vendor 3 set it:
        // neither the id nor the insertion order can pick vendor 3, only price-time priority (D-35).
        $product = resolverProduct(
            [1 => 500, 3 => 500],
            [1 => now()->subDay(), 3 => now()->subDays(2)],
        );

        $lines = (new PriceResolver)->resolve(resolverCart([[$product->id, 3]]));

        expect($lines[0]->vendorId)->toBe(3)
            ->and($lines[0]->vendorName)->toBe('Vendor 3')
            ->and($lines[0]->unitPrice)->toBe(500)
            ->and($lines[0]->subtotal)->toBe(1500);
    });

    it('falls back to the lowest vendor id when tied offers reached the price at the same moment', function () {
        resolverVendors(3);
        $sameMoment = now()->subDay()->startOfSecond();
        // Vendor 3's offer is inserted first, so only the vendor-id fallback can pick vendor 1.
        $product = resolverProduct([3 => 500, 1 => 500], [3 => $sameMoment, 1 => $sameMoment]);

        $lines = (new PriceResolver)->resolve(resolverCart([[$product->id, 3]]));

        expect($lines[0]->vendorId)->toBe(1)
            ->and($lines[0]->vendorName)->toBe('Vendor 1')
            ->and($lines[0]->unitPrice)->toBe(500);
    });

    it('lets a cheaper offer win however recently it was set, since time only breaks a tie', function () {
        resolverVendors(3);
        // Vendor 3 has held 500 for a year; vendor 2 undercut by one cent just now.
        $product = resolverProduct([3 => 500, 2 => 499], [3 => now()->subYear(), 2 => now()]);

        $lines = (new PriceResolver)->resolve(resolverCart([[$product->id, 2]]));

        expect($lines[0]->vendorId)->toBe(2)
            ->and($lines[0]->unitPrice)->toBe(499)
            ->and($lines[0]->subtotal)->toBe(998);
    });

    it('returns one priced line per cart line, in cart order, with the product and category', function () {
        resolverVendors(2);
        $first = resolverProduct([1 => 300]);
        $second = resolverProduct([2 => 700]);

        $lines = (new PriceResolver)->resolve(resolverCart([[$second->id, 1], [$first->id, 4]]));

        expect(array_map(fn (PricedLine $line): int => $line->productId, $lines))->toBe([$second->id, $first->id])
            ->and($lines[1]->productName)->toBe($first->name)
            ->and($lines[1]->categorySlug)->toBe($first->category->slug)
            ->and($lines[1]->categoryName)->toBe($first->category->name);
    });

    it('reads every offer in one query, however many products the cart has', function () {
        resolverVendors(2);
        $products = collect(range(1, 5))->map(fn (): Product => resolverProduct([1 => 100, 2 => 200]));

        DB::enableQueryLog();
        (new PriceResolver)->resolve(resolverCart($products->map(fn (Product $p): array => [$p->id, 1])->all()));

        $offerQueries = collect(DB::getQueryLog())
            ->filter(fn (array $query): bool => str_contains($query['query'], 'from "vendor_offers"'));

        // One offers query plus one batched eager load each for products, categories and vendors.
        expect($offerQueries)->toHaveCount(1)
            ->and(DB::getQueryLog())->toHaveCount(4);
    });

    it('rejects a product that has no offer with a validation error on its cart line', function () {
        resolverVendors(1);
        $offered = resolverProduct([1 => 100]);
        $withoutOffer = resolverProduct([]);

        expect(fn () => (new PriceResolver)->resolve(resolverCart([[$offered->id, 1], [$withoutOffer->id, 1]])))
            ->toThrow(function (ValidationException $exception): void {
                expect($exception->errors())->toBe([
                    'items.1.product_id' => [PriceResolver::NO_OFFER_MESSAGE],
                ]);
            });
    });
});
