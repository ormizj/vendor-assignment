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
            // Name snapshots of the product the item points at (D-29).
            'product_name' => fn (array $attributes): string => self::snapshotOf($attributes)->name,
            'category_slug' => fn (array $attributes): string => self::snapshotOf($attributes)->category->slug,
            'category_name' => fn (array $attributes): string => self::snapshotOf($attributes)->category->name,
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

    /**
     * The product (with its category) an item's name snapshots are taken from; a bad product_id fails loudly.
     *
     * @param  array<string, mixed>  $attributes
     */
    private static function snapshotOf(array $attributes): Product
    {
        return Product::query()->with('category')->findOrFail($attributes['product_id']);
    }
}
