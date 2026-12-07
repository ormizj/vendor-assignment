<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Enums\DiscountScope;
use App\Models\OrderItem;
use App\Models\OrderItemDiscount;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<OrderItemDiscount>
 */
class OrderItemDiscountFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'order_item_id' => OrderItem::factory(),
            'rule_key' => 'category',
            'label' => 'Electronics −10%',
            'scope' => DiscountScope::Line,
            'amount' => fake()->numberBetween(1, 1000), // cents
        ];
    }
}
