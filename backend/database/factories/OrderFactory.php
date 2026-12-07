<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\SubOrder;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;

/**
 * A placed order with one sub-order holding one undiscounted item, so every order has at least one
 * sub-order and the totals add up at every level. It dispatches no jobs (seeding never notifies).
 *
 * @extends Factory<Order>
 */
class OrderFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        $subtotal = fake()->numberBetween(500, 50000); // cents

        return [
            'customer_id' => Customer::factory(),
            'currency' => 'USD',
            'subtotal' => $subtotal,
            'discount_total' => 0,
            'total' => $subtotal,
        ];
    }

    /**
     * Built with has() rather than afterCreating so recycle() reaches the sub-order's vendor and the
     * item's product. Each child copies its parent's totals, so the sums hold at every level.
     */
    public function configure(): static
    {
        $item = OrderItem::factory()->state(fn (array $attributes, ?Model $subOrder): array => $subOrder instanceof SubOrder ? [
            'vendor_id' => $subOrder->vendor_id,
            'quantity' => 1,
            'unit_price' => $subOrder->subtotal,
            'line_subtotal' => $subOrder->subtotal,
            'discount_total' => $subOrder->discount_total,
            'line_total' => $subOrder->total,
        ] : []);

        $subOrder = SubOrder::factory()
            ->state(fn (array $attributes, ?Model $order): array => $order instanceof Order ? [
                'subtotal' => $order->subtotal,
                'discount_total' => $order->discount_total,
                'total' => $order->total,
            ] : [])
            ->has($item, 'items');

        return $this->has($subOrder, 'subOrders');
    }

    /**
     * An order without the auto-built sub-order, for SubOrderFactory's own parent, so that
     * SubOrder::factory()->create() leaves exactly one sub-order on its order. Call it before any has().
     */
    public function withoutSubOrders(): static
    {
        return $this->newInstance(['has' => new Collection]);
    }
}
