<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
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
        ];
    }
}
