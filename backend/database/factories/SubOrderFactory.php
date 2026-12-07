<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Enums\SubOrderStatus;
use App\Models\Order;
use App\Models\SubOrder;
use App\Models\Vendor;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<SubOrder>
 */
class SubOrderFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        $subtotal = fake()->numberBetween(500, 50000); // cents

        return [
            'order_id' => Order::factory()->withoutSubOrders(),
            'vendor_id' => Vendor::factory(),
            'status' => SubOrderStatus::Pending,
            'subtotal' => $subtotal,
            'discount_total' => 0,
            'total' => $subtotal,
        ];
    }

    public function notified(): static
    {
        return $this->state(['status' => SubOrderStatus::Notified]);
    }
}
