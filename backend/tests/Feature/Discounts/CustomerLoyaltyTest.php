<?php

declare(strict_types=1);

use App\Models\Customer;
use App\Models\Order;
use Illuminate\Database\Eloquent\MissingAttributeException;

/** A customer with `$orders` prior orders, loaded the way the pipeline loads it. */
function loyaltyCustomerWithOrders(int $orders): Customer
{
    $customer = Customer::factory()->create();

    if ($orders > 0) {
        Order::factory()->count($orders)->for($customer)->create();
    }

    return Customer::withCount('orders')->findOrFail($customer->id);
}

describe('Customer is_loyal', function () {
    it('is loyal from the configured minimum of 3 prior orders', function (int $orders, bool $expected) {
        expect(loyaltyCustomerWithOrders($orders)->is_loyal)->toBe($expected);
    })->with([
        'no orders' => [0, false],
        '2 orders: one short' => [2, false],
        '3 orders: at the minimum' => [3, true],
        '4 orders: above the minimum' => [4, true],
    ]);

    it('reads the minimum from discounts.loyalty.min_orders', function () {
        config(['discounts.loyalty.min_orders' => 5]);

        expect(loyaltyCustomerWithOrders(4)->is_loyal)->toBeFalse()
            ->and(loyaltyCustomerWithOrders(5)->is_loyal)->toBeTrue();
    });

    it('counts only the customer\'s own orders', function () {
        Order::factory()->count(3)->for(Customer::factory())->create();

        expect(loyaltyCustomerWithOrders(2)->is_loyal)->toBeFalse();
    });

    it('requires the order count to be loaded with withCount instead of counting lazily', function () {
        $customer = Customer::factory()->create();
        Order::factory()->count(3)->for($customer)->create();

        $withoutCount = Customer::findOrFail($customer->id);

        expect(fn () => $withoutCount->is_loyal)->toThrow(MissingAttributeException::class);
    });
});
