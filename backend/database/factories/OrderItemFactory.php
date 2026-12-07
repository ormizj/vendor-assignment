<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\OrderItem;
use App\Models\Product;
use App\Models\SubOrder;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<OrderItem>
 */
class OrderItemFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        $quantity = fake()->numberBetween(1, 5);
        $unitPrice = fake()->numberBetween(100, 10000); // cents

        return [
            'sub_order_id' => SubOrder::factory(),
            'product_id' => Product::factory(),
            // The item's vendor is its sub-order's vendor.
            'vendor_id' => fn (array $attributes): int => SubOrder::query()
                ->whereKey($attributes['sub_order_id'])
                ->value('vendor_id'),
            'quantity' => $quantity,
            'unit_price' => $unitPrice,
            'line_subtotal' => $quantity * $unitPrice,
            'discount_total' => 0,
            'line_total' => $quantity * $unitPrice,
        ];
    }
}
