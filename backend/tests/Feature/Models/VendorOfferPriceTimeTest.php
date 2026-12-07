<?php

declare(strict_types=1);

use App\Models\Category;
use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Carbon\CarbonImmutable;

use function Pest\Laravel\getJson;
use function Pest\Laravel\travelTo;

/** Vendors with fixed ids 1 (A), 2 (B) and 3 (C), so the last-resort tie-break by lowest vendor id is explicit. */
function priceTimeVendors(): void
{
    foreach ([1 => 'Vendor A', 2 => 'Vendor B', 3 => 'Vendor C'] as $id => $name) {
        Vendor::factory()->create(['id' => $id, 'name' => $name]);
    }
}

/** An offer created the way a vendor would set a price: no explicit time, so the observer stamps it. */
function priceTimeOffer(Product $product, int $vendorId, int $price): VendorOffer
{
    return VendorOffer::query()->create(['product_id' => $product->id, 'vendor_id' => $vendorId, 'price' => $price]);
}

/** The stored price_changed_at, read back from the database, to the second. */
function priceTimeStored(VendorOffer $offer): string
{
    return $offer->refresh()->price_changed_at->toDateTimeString();
}

describe('VendorOffer price_changed_at', function () {
    it('stamps the current time when an offer is created without one', function () {
        priceTimeVendors();
        travelTo(CarbonImmutable::parse('2026-12-01 09:00:00'));

        $offer = priceTimeOffer(Product::factory()->create(), 1, 150);

        expect(priceTimeStored($offer))->toBe('2026-12-01 09:00:00');
    });

    it('casts price_changed_at to an immutable date', function () {
        priceTimeVendors();
        $offer = priceTimeOffer(Product::factory()->create(), 1, 150);

        expect($offer->refresh()->price_changed_at)->toBeInstanceOf(CarbonImmutable::class);
    });

    it('keeps an explicit time given when the offer is created', function () {
        priceTimeVendors();
        travelTo(CarbonImmutable::parse('2026-12-01 09:00:00'));

        $offer = VendorOffer::query()->create([
            'product_id' => Product::factory()->create()->id,
            'vendor_id' => 1,
            'price' => 150,
            'price_changed_at' => CarbonImmutable::parse('2026-11-20 08:30:00'),
        ]);

        expect(priceTimeStored($offer))->toBe('2026-11-20 08:30:00');
    });

    it('restarts the clock when the price changes', function () {
        priceTimeVendors();
        travelTo(CarbonImmutable::parse('2026-12-01 09:00:00'));
        $offer = priceTimeOffer(Product::factory()->create(), 1, 150);

        travelTo(CarbonImmutable::parse('2026-12-03 14:15:00'));
        $offer->update(['price' => 140]);

        expect(priceTimeStored($offer))->toBe('2026-12-03 14:15:00')
            ->and($offer->refresh()->price)->toBe(140);
    });

    it('keeps an explicit time given together with a new price', function () {
        priceTimeVendors();
        travelTo(CarbonImmutable::parse('2026-12-01 09:00:00'));
        $offer = priceTimeOffer(Product::factory()->create(), 1, 150);

        travelTo(CarbonImmutable::parse('2026-12-03 14:15:00'));
        $offer->update(['price' => 140, 'price_changed_at' => CarbonImmutable::parse('2026-12-02 10:00:00')]);

        expect(priceTimeStored($offer))->toBe('2026-12-02 10:00:00');
    });

    it('keeps the time when a save does not change the price', function (Closure $save) {
        priceTimeVendors();
        travelTo(CarbonImmutable::parse('2026-12-01 09:00:00'));
        $offer = priceTimeOffer(Product::factory()->create(), 1, 150);

        travelTo(CarbonImmutable::parse('2026-12-03 14:15:00'));
        $save($offer);

        expect(priceTimeStored($offer))->toBe('2026-12-01 09:00:00')
            ->and($offer->refresh()->price)->toBe(150);
    })->with([
        'the same price saved again' => fn (): Closure => fn (VendorOffer $offer) => $offer->update(['price' => 150]),
        'another attribute changed' => fn (): Closure => fn (VendorOffer $offer) => $offer->update(['vendor_id' => 2]),
        'nothing changed' => fn (): Closure => fn (VendorOffer $offer) => $offer->save(),
    ]);

    it('lets a vendor that matched a price keep the line once the first vendor re-enters at that price', function () {
        priceTimeVendors();
        $pens = Product::factory()
            ->for(Category::factory()->create(['name' => 'Stationery', 'slug' => 'stationery']))
            ->create(['name' => 'Ballpoint pens']);
        $bestOffer = fn (): mixed => getJson('/api/products')->assertOk()->json('data.0.best_offer');

        // Monday 09:00: vendor C (id 3) sets $1.50.
        travelTo(CarbonImmutable::parse('2026-11-30 09:00:00'));
        $vendorC = priceTimeOffer($pens, 3, 150);

        expect($bestOffer())->toBe(['vendor' => ['id' => 3, 'name' => 'Vendor C'], 'unit_price' => 150]);

        // Tuesday 09:00: vendor A (id 1) matches $1.50. Matching later doesn't take the line, despite the lower id.
        travelTo(CarbonImmutable::parse('2026-12-01 09:00:00'));
        priceTimeOffer($pens, 1, 150);

        expect($bestOffer())->toBe(['vendor' => ['id' => 3, 'name' => 'Vendor C'], 'unit_price' => 150]);

        // Wednesday 09:00: vendor C raises to $1.60, so vendor A is simply cheapest.
        travelTo(CarbonImmutable::parse('2026-12-02 09:00:00'));
        $vendorC->update(['price' => 160]);

        expect($bestOffer())->toBe(['vendor' => ['id' => 1, 'name' => 'Vendor A'], 'unit_price' => 150]);

        // Thursday 09:00: vendor C drops back to $1.50. Its clock restarted, and A has held $1.50 since Tuesday.
        travelTo(CarbonImmutable::parse('2026-12-03 09:00:00'));
        $vendorC->update(['price' => 150]);

        expect($bestOffer())->toBe(['vendor' => ['id' => 1, 'name' => 'Vendor A'], 'unit_price' => 150]);
    });
});
