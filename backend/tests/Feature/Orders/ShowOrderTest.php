<?php

declare(strict_types=1);

use App\Enums\DiscountScope;
use App\Enums\SubOrderStatus;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\OrderItemDiscount;
use App\Models\Product;
use App\Models\SubOrder;
use App\Models\Vendor;
use Illuminate\Support\Carbon;

use function Pest\Laravel\freezeSecond;
use function Pest\Laravel\getJson;

/**
 * One persisted item with its discounts, as [rule_key, label, scope, amount].
 *
 * @param  array{quantity: int, unit_price: int, line_subtotal: int, discount_total: int, line_total: int}  $snapshot
 * @param  list<array{string, string, DiscountScope, int}>  $discounts
 */
function showItem(SubOrder $subOrder, Product $product, array $snapshot, array $discounts): void
{
    $item = OrderItem::factory()->for($subOrder)->for($product)->create($snapshot);

    foreach ($discounts as [$ruleKey, $label, $scope, $amount]) {
        OrderItemDiscount::factory()->for($item)->create([
            'rule_key' => $ruleKey, 'label' => $label, 'scope' => $scope, 'amount' => $amount,
        ]);
    }
}

describe('GET /api/orders/{order}', function () {
    it('returns the placed order with its sub-orders, items, categories and discounts', function () {
        freezeSecond();
        $customer = Customer::factory()->create(['name' => 'Dana Loyal']);
        $vendorA = Vendor::factory()->create(['name' => 'Vendor A']);
        $vendorB = Vendor::factory()->create(['name' => 'Vendor B']);
        $electronics = Category::factory()->create(['name' => 'Electronics', 'slug' => 'electronics']);
        $stationery = Category::factory()->create(['name' => 'Stationery', 'slug' => 'stationery']);
        $usbC = Product::factory()->for($electronics)->create(['name' => 'USB-C cable']);
        $headphones = Product::factory()->for($electronics)->create(['name' => 'Headphones']);
        $notebook = Product::factory()->for($stationery)->create(['name' => 'Notebook']);

        // The reference cart, persisted as OrderPlacer would store it.
        $order = Order::factory()->withoutSubOrders()->for($customer)->create([
            'currency' => 'USD', 'subtotal' => 33500, 'discount_total' => 4715, 'total' => 28785,
        ]);
        $subA = SubOrder::factory()->for($order)->for($vendorA)->create([
            'status' => SubOrderStatus::Pending, 'subtotal' => 13500, 'discount_total' => 1815, 'total' => 11685,
        ]);
        $subB = SubOrder::factory()->for($order)->for($vendorB)->notified()->create([
            'subtotal' => 20000, 'discount_total' => 2900, 'total' => 17100,
        ]);

        $category = 'Electronics −10%';
        $loyalty = 'Loyal customer −5%';
        showItem($subA, $usbC, ['quantity' => 12, 'unit_price' => 1000, 'line_subtotal' => 12000, 'discount_total' => 1740, 'line_total' => 10260], [
            ['category', $category, DiscountScope::Line, 1200],
            ['loyalty', $loyalty, DiscountScope::Order, 540],
        ]);
        showItem($subA, $notebook, ['quantity' => 3, 'unit_price' => 500, 'line_subtotal' => 1500, 'discount_total' => 75, 'line_total' => 1425], [
            ['loyalty', $loyalty, DiscountScope::Order, 75],
        ]);
        showItem($subB, $headphones, ['quantity' => 2, 'unit_price' => 10000, 'line_subtotal' => 20000, 'discount_total' => 2900, 'line_total' => 17100], [
            ['category', $category, DiscountScope::Line, 2000],
            ['loyalty', $loyalty, DiscountScope::Order, 900],
        ]);

        $response = getJson("/api/orders/{$order->id}")->assertOk();

        $placedAt = $response->json('data.placed_at');
        expect($placedAt)->toBeString()
            ->toMatch('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/')
            ->and(Carbon::parse($placedAt)->equalTo($order->created_at))->toBeTrue();

        $categoryDiscount = fn (int $amount): array => ['rule_key' => 'category', 'label' => $category, 'scope' => 'line', 'amount' => $amount];
        $loyaltyDiscount = fn (int $amount): array => ['rule_key' => 'loyalty', 'label' => $loyalty, 'scope' => 'order', 'amount' => $amount];
        $electronicsJson = ['slug' => 'electronics', 'name' => 'Electronics'];

        $response->assertExactJson(['data' => [
            'id' => $order->id,
            'placed_at' => $placedAt,
            'customer' => ['id' => $customer->id, 'name' => 'Dana Loyal'],
            'currency' => 'USD',
            'subtotal' => 33500,
            'discount_total' => 4715,
            'total' => 28785,
            // The summary is grouped from the stored item discounts: 1200 + 2000 and 540 + 75 + 900.
            'discounts' => [$categoryDiscount(3200), $loyaltyDiscount(1515)],
            'sub_orders' => [
                [
                    'id' => $subA->id,
                    'vendor' => ['id' => $vendorA->id, 'name' => 'Vendor A'],
                    'status' => 'pending',
                    'subtotal' => 13500,
                    'discount_total' => 1815,
                    'total' => 11685,
                    'items' => [
                        [
                            'product' => ['id' => $usbC->id, 'name' => 'USB-C cable', 'category' => $electronicsJson],
                            'quantity' => 12,
                            'unit_price' => 1000,
                            'line_subtotal' => 12000,
                            'discount_total' => 1740,
                            'line_total' => 10260,
                            'discounts' => [$categoryDiscount(1200), $loyaltyDiscount(540)],
                        ],
                        [
                            'product' => ['id' => $notebook->id, 'name' => 'Notebook', 'category' => ['slug' => 'stationery', 'name' => 'Stationery']],
                            'quantity' => 3,
                            'unit_price' => 500,
                            'line_subtotal' => 1500,
                            'discount_total' => 75,
                            'line_total' => 1425,
                            'discounts' => [$loyaltyDiscount(75)],
                        ],
                    ],
                ],
                [
                    'id' => $subB->id,
                    'vendor' => ['id' => $vendorB->id, 'name' => 'Vendor B'],
                    'status' => 'notified',
                    'subtotal' => 20000,
                    'discount_total' => 2900,
                    'total' => 17100,
                    'items' => [
                        [
                            'product' => ['id' => $headphones->id, 'name' => 'Headphones', 'category' => $electronicsJson],
                            'quantity' => 2,
                            'unit_price' => 10000,
                            'line_subtotal' => 20000,
                            'discount_total' => 2900,
                            'line_total' => 17100,
                            'discounts' => [$categoryDiscount(2000), $loyaltyDiscount(900)],
                        ],
                    ],
                ],
            ],
        ]]);
    });

    it('answers an unknown order id with a json 404', function () {
        getJson('/api/orders/999999')
            ->assertNotFound()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['message' => 'Order not found.']);
    });

    it('answers an order id too large for an integer with a json 404, not a 500', function () {
        getJson('/api/orders/99999999999999999999')
            ->assertNotFound()
            ->assertHeader('Content-Type', 'application/json');
    });

    it('answers a non-numeric order id with a json 404', function () {
        getJson('/api/orders/abc')
            ->assertNotFound()
            ->assertHeader('Content-Type', 'application/json');
    });
});
