<?php

declare(strict_types=1);

use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

use function Pest\Laravel\postJson;

/**
 * The reference cart from .claude/rules/30-discount-engine.md: vendors A (1), B (2), C (3); USB-C at
 * A 1000 / B 1100 / C 1200, Headphones at A 10500 / B 10000, Notebook at A 500 / C 500 (a tie).
 * The customer has `$priorOrders` orders already; 3 makes them loyal.
 *
 * @return array{customer: Customer, usbC: Product, headphones: Product, notebook: Product}
 */
function quoteReferenceCatalogue(int $priorOrders = 3): array
{
    // Vendors first: the prior orders' factories create vendors of their own.
    foreach ([1 => 'Vendor A', 2 => 'Vendor B', 3 => 'Vendor C'] as $id => $name) {
        Vendor::factory()->create(['id' => $id, 'name' => $name]);
    }

    $electronics = Category::factory()->create(['name' => 'Electronics', 'slug' => 'electronics']);
    $stationery = Category::factory()->create(['name' => 'Stationery', 'slug' => 'stationery']);

    $usbC = Product::factory()->for($electronics)->create(['name' => 'USB-C cable']);
    $headphones = Product::factory()->for($electronics)->create(['name' => 'Headphones']);
    $notebook = Product::factory()->for($stationery)->create(['name' => 'Notebook']);

    foreach ([[$usbC, 1, 1000], [$usbC, 2, 1100], [$usbC, 3, 1200], [$headphones, 1, 10500],
        [$headphones, 2, 10000], [$notebook, 3, 500], [$notebook, 1, 500]] as [$product, $vendorId, $price]) {
        VendorOffer::factory()->for($product)->create(['vendor_id' => $vendorId, 'price' => $price]);
    }

    $customer = Customer::factory()->create(['name' => 'Dana Loyal']);

    if ($priorOrders > 0) {
        Order::factory()->count($priorOrders)->for($customer)->create();
    }

    return ['customer' => $customer, 'usbC' => $usbC, 'headphones' => $headphones, 'notebook' => $notebook];
}

/**
 * 12 × USB-C, 2 × Headphones, 3 × Notebook.
 *
 * @param  array{customer: Customer, usbC: Product, headphones: Product, notebook: Product}  $catalogue
 * @return array{customer_id: int, items: list<array{product_id: int, quantity: int}>}
 */
function quoteReferencePayload(array $catalogue): array
{
    return [
        'customer_id' => $catalogue['customer']->id,
        'items' => [
            ['product_id' => $catalogue['usbC']->id, 'quantity' => 12],
            ['product_id' => $catalogue['headphones']->id, 'quantity' => 2],
            ['product_id' => $catalogue['notebook']->id, 'quantity' => 3],
        ],
    ];
}

/** @return array<string, int> */
function quoteRowCounts(): array
{
    return collect(['orders', 'sub_orders', 'order_items', 'order_item_discounts', 'jobs'])
        ->mapWithKeys(fn (string $table): array => [$table => DB::table($table)->count()])
        ->all();
}

/**
 * Removes the keys only a placed order has: id, placed_at, sub_orders[].id, sub_orders[].status.
 *
 * @param  array<string, mixed>  $order
 * @return array<string, mixed>
 */
function quoteWithoutOrderOnlyKeys(array $order): array
{
    unset($order['id'], $order['placed_at']);

    /** @var list<array<string, mixed>> $subOrders */
    $subOrders = $order['sub_orders'];
    $order['sub_orders'] = array_map(function (array $subOrder): array {
        unset($subOrder['id'], $subOrder['status']);

        return $subOrder;
    }, $subOrders);

    return $order;
}

describe('POST /api/cart/quote', function () {
    it('prices the reference cart to the exact cent: 28785 in total, Vendor A 11685, Vendor B 17100', function () {
        $catalogue = quoteReferenceCatalogue();

        $category = fn (int $amount): array => ['rule_key' => 'category', 'label' => 'Electronics −10%', 'scope' => 'line', 'amount' => $amount];
        $loyalty = fn (int $amount): array => ['rule_key' => 'loyalty', 'label' => 'Loyal customer −5%', 'scope' => 'order', 'amount' => $amount];
        $electronics = ['slug' => 'electronics', 'name' => 'Electronics'];

        // Exact JSON: also proves the quote carries no id, placed_at, sub_orders[].id or sub_orders[].status.
        postJson('/api/cart/quote', quoteReferencePayload($catalogue))
            ->assertOk()
            ->assertExactJson(['data' => [
                'customer' => ['id' => $catalogue['customer']->id, 'name' => 'Dana Loyal'],
                'currency' => 'USD',
                'subtotal' => 33500,
                'discount_total' => 4715,
                'total' => 28785,
                'discounts' => [$category(3200), $loyalty(1515)],
                'sub_orders' => [
                    [
                        'vendor' => ['id' => 1, 'name' => 'Vendor A'],
                        'subtotal' => 13500,
                        'discount_total' => 1815,
                        'total' => 11685,
                        'items' => [
                            [
                                'product' => ['id' => $catalogue['usbC']->id, 'name' => 'USB-C cable', 'category' => $electronics],
                                'quantity' => 12,
                                'unit_price' => 1000,
                                'line_subtotal' => 12000,
                                'discount_total' => 1740,
                                'line_total' => 10260,
                                // Category (−1200) beats quantity (−600); then the loyalty share.
                                'discounts' => [$category(1200), $loyalty(540)],
                            ],
                            [
                                'product' => ['id' => $catalogue['notebook']->id, 'name' => 'Notebook', 'category' => ['slug' => 'stationery', 'name' => 'Stationery']],
                                'quantity' => 3,
                                'unit_price' => 500,
                                'line_subtotal' => 1500,
                                'discount_total' => 75,
                                'line_total' => 1425,
                                'discounts' => [$loyalty(75)],
                            ],
                        ],
                    ],
                    [
                        'vendor' => ['id' => 2, 'name' => 'Vendor B'],
                        'subtotal' => 20000,
                        'discount_total' => 2900,
                        'total' => 17100,
                        'items' => [
                            [
                                'product' => ['id' => $catalogue['headphones']->id, 'name' => 'Headphones', 'category' => $electronics],
                                'quantity' => 2,
                                'unit_price' => 10000,
                                'line_subtotal' => 20000,
                                'discount_total' => 2900,
                                'line_total' => 17100,
                                'discounts' => [$category(2000), $loyalty(900)],
                            ],
                        ],
                    ],
                ],
            ]]);
    });

    it('leaves out the order-only keys instead of sending them as null', function () {
        $quote = postJson('/api/cart/quote', quoteReferencePayload(quoteReferenceCatalogue()))->assertOk()->json('data');

        expect($quote)->not->toHaveKey('id')
            ->and($quote)->not->toHaveKey('placed_at')
            ->and(array_keys($quote['customer']))->toEqualCanonicalizing(['id', 'name']);

        foreach ($quote['sub_orders'] as $subOrder) {
            expect($subOrder)->not->toHaveKey('id')
                ->and($subOrder)->not->toHaveKey('status');
        }
    });

    it('writes no rows and queues no job', function () {
        Queue::fake();
        $payload = quoteReferencePayload(quoteReferenceCatalogue());
        // The loyal customer's 3 prior orders already exist, so compare before and after.
        $before = quoteRowCounts();

        postJson('/api/cart/quote', $payload)->assertOk();

        expect(quoteRowCounts())->toBe($before)
            ->and($before['order_item_discounts'])->toBe(0)
            ->and($before['jobs'])->toBe(0);
        Queue::assertNothingPushed();
    });

    it('returns the same numbers as the order placed from the same cart', function () {
        Queue::fake();
        $payload = quoteReferencePayload(quoteReferenceCatalogue());

        $quote = postJson('/api/cart/quote', $payload)->assertOk()->json('data');
        $order = postJson('/api/orders', $payload)->assertCreated()->json('data');

        expect(quoteWithoutOrderOnlyKeys($order))->toBe($quote)
            ->and($quote['total'])->toBe(28785);
    });

    it('gives a customer who is not loyal no loyalty discount', function () {
        $quote = postJson('/api/cart/quote', quoteReferencePayload(quoteReferenceCatalogue(priorOrders: 0)))
            ->assertOk()
            ->json('data');

        $ruleKeys = [];
        foreach ($quote['sub_orders'] as $subOrder) {
            foreach ($subOrder['items'] as $item) {
                foreach ($item['discounts'] as $discount) {
                    $ruleKeys[] = $discount['rule_key'];
                }
            }
        }

        // Stage 1 only: 33500 − 1200 − 2000 = 30300.
        expect($quote['subtotal'])->toBe(33500)
            ->and($quote['discount_total'])->toBe(3200)
            ->and($quote['total'])->toBe(30300)
            ->and($quote['discounts'])->toBe([
                ['rule_key' => 'category', 'label' => 'Electronics −10%', 'scope' => 'line', 'amount' => 3200],
            ])
            ->and(array_values(array_unique($ruleKeys)))->toBe(['category'])
            // Vendor A: (12000 − 1200) + 1500 = 12300. Vendor B: 20000 − 2000 = 18000.
            ->and(array_column($quote['sub_orders'], 'total'))->toBe([12300, 18000]);
    });
});
