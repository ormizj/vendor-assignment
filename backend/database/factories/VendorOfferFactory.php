<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<VendorOffer>
 */
class VendorOfferFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'product_id' => Product::factory(),
            'vendor_id' => Vendor::factory(),
            'price' => fake()->numberBetween(100, 50000), // cents
            // A fixed moment, not now(): offers made in one test must share a time even if the clock crosses a
            // second, so a tie between factory offers always falls to the lowest vendor id (D-35). A test that
            // means time to decide a tie sets it explicitly.
            'price_changed_at' => CarbonImmutable::parse('2026-01-01 00:00:00'),
        ];
    }
}
