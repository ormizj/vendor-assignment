<?php

declare(strict_types=1);

use App\Enums\DiscountScope;
use App\Enums\SubOrderStatus;
use App\Jobs\NotifyVendorJob;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\OrderItemDiscount;
use App\Models\Product;
use App\Models\SubOrder;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Queue;

use function Pest\Laravel\getJson;
use function Pest\Laravel\postJson;

/** Vendors with fixed ids 1 (A), 2 (B) and 3 (C), so the last-resort tie-break by lowest vendor id is explicit. */
function placeVendors(): void
{
    foreach ([1 => 'Vendor A', 2 => 'Vendor B', 3 => 'Vendor C'] as $id => $name) {
        Vendor::factory()->create(['id' => $id, 'name' => $name]);
    }
}

/**
 * @param  array<int, int>  $prices  vendor id => price in cents, inserted in this order
 * @param  array<int, CarbonInterface>  $changedAt  vendor id => when that vendor set its price (default: the factory's fixed time)
 */
function placeProduct(string $name, Category $category, array $prices, array $changedAt = []): Product
{
    $product = Product::factory()->for($category)->create(['name' => $name]);

    foreach ($prices as $vendorId => $price) {
        $attributes = ['vendor_id' => $vendorId, 'price' => $price];

        if (isset($changedAt[$vendorId])) {
            $attributes['price_changed_at'] = $changedAt[$vendorId];
        }

        VendorOffer::factory()->for($product)->create($attributes);
    }

    return $product;
}

/**
 * The reference cart from .claude/rules/30-discount-engine.md. The customer has `$priorOrders` orders
 * already; 3 makes them loyal.
 *
 * @return array{customer: Customer, usbC: Product, headphones: Product, notebook: Product}
 */
function placeReferenceCatalogue(int $priorOrders = 3): array
{
    // Vendors first: the prior orders' factories create vendors of their own.
    placeVendors();
    $electronics = Category::factory()->create(['name' => 'Electronics', 'slug' => 'electronics']);
    $stationery = Category::factory()->create(['name' => 'Stationery', 'slug' => 'stationery']);

    $usbC = placeProduct('USB-C cable', $electronics, [1 => 1000, 2 => 1100, 3 => 1200]);
    $headphones = placeProduct('Headphones', $electronics, [1 => 10500, 2 => 10000]);
    $notebook = placeProduct('Notebook', $stationery, [3 => 500, 1 => 500]);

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
function placeReferencePayload(array $catalogue): array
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

/**
 * An item's stored discount rows (rule_key, label, scope, amount), in id order.
 *
 * @return array<int, array<string, mixed>>
 */
function placeStoredDiscounts(int $orderId, int $productId): array
{
    $item = OrderItem::query()
        ->whereHas('subOrder', fn (Builder $query): Builder => $query->where('order_id', $orderId))
        ->where('product_id', $productId)
        ->with('discounts')
        ->sole();

    return $item->discounts
        ->sortBy('id')
        ->map(fn (OrderItemDiscount $discount): array => $discount->only(['rule_key', 'label', 'scope', 'amount']))
        ->values()
        ->all();
}

beforeEach(function () {
    // The test queue driver is sync; faking it keeps the jobs from running inside the request.
    Queue::fake();
});

describe('POST /api/orders', function () {
    it('creates one sub-order per vendor, each holding exactly its own items', function () {
        placeVendors();
        $category = Category::factory()->create(['slug' => 'stationery']);
        $cable = placeProduct('Cable', $category, [1 => 300, 2 => 400]);
        $mouse = placeProduct('Mouse', $category, [1 => 900, 2 => 700]);
        $stand = placeProduct('Stand', $category, [3 => 1500]);
        $pen = placeProduct('Pen', $category, [1 => 100]);
        $customer = Customer::factory()->create();

        $response = postJson('/api/orders', [
            'customer_id' => $customer->id,
            'items' => [
                ['product_id' => $cable->id, 'quantity' => 2],
                ['product_id' => $mouse->id, 'quantity' => 1],
                ['product_id' => $stand->id, 'quantity' => 1],
                ['product_id' => $pen->id, 'quantity' => 1],
            ],
        ])->assertCreated();

        $order = Order::with('subOrders.items')->findOrFail($response->json('data.id'));
        $stored = $order->subOrders
            ->sortBy('vendor_id')
            ->mapWithKeys(fn (SubOrder $subOrder): array => [
                $subOrder->vendor_id => $subOrder->items->pluck('product_id')->sort()->values()->all(),
            ])
            ->all();
        $itemVendorsMatch = $order->subOrders->every(
            fn (SubOrder $subOrder): bool => $subOrder->items->every(fn (OrderItem $item): bool => $item->vendor_id === $subOrder->vendor_id),
        );

        expect($order->subOrders)->toHaveCount(3)
            ->and($stored)->toBe([
                1 => collect([$cable->id, $pen->id])->sort()->values()->all(),
                2 => [$mouse->id],
                3 => [$stand->id],
            ])
            ->and($itemVendorsMatch)->toBeTrue()
            ->and(array_column($response->json('data.sub_orders'), 'vendor'))->toBe([
                ['id' => 1, 'name' => 'Vendor A'],
                ['id' => 2, 'name' => 'Vendor B'],
                ['id' => 3, 'name' => 'Vendor C'],
            ])
            ->and(array_map(
                fn (array $subOrder): array => array_column(array_column($subOrder['items'], 'product'), 'id'),
                $response->json('data.sub_orders'),
            ))->toBe([[$cable->id, $pen->id], [$mouse->id], [$stand->id]])
            // Cable 2 × 300 + Pen 100 = 700; Mouse 700; Stand 1500.
            ->and(array_column($response->json('data.sub_orders'), 'total'))->toBe([700, 700, 1500])
            ->and($response->json('data.total'))->toBe(2900);
    });

    it('stores the lowest offer on each item, a price tie going to the vendor that set the price first', function () {
        placeVendors();
        $category = Category::factory()->create(['slug' => 'stationery']);
        $cheapest = placeProduct('Stapler', $category, [1 => 1500, 2 => 1200, 3 => 1300]);
        // Vendors 2 and 3 tie at 800. Vendor 3 set 800 two days ago and vendor 2 matched it yesterday, so vendor 3
        // keeps the tie: neither the lower id nor the earlier insertion (both vendor 2's) picks it, only the time.
        $tied = placeProduct(
            'Ruler',
            $category,
            [1 => 900, 2 => 800, 3 => 800],
            [2 => now()->subDay(), 3 => now()->subDays(2)],
        );
        $customer = Customer::factory()->create();

        $orderId = postJson('/api/orders', [
            'customer_id' => $customer->id,
            'items' => [
                ['product_id' => $cheapest->id, 'quantity' => 2],
                ['product_id' => $tied->id, 'quantity' => 3],
            ],
        ])->assertCreated()->json('data.id');

        $items = OrderItem::query()
            ->whereHas('subOrder', fn (Builder $query): Builder => $query->where('order_id', $orderId))
            ->get()
            ->keyBy('product_id');

        expect($items[$cheapest->id]->only(['vendor_id', 'unit_price', 'line_subtotal']))
            ->toBe(['vendor_id' => 2, 'unit_price' => 1200, 'line_subtotal' => 2400])
            ->and($items[$tied->id]->only(['vendor_id', 'unit_price', 'line_subtotal']))
            ->toBe(['vendor_id' => 3, 'unit_price' => 800, 'line_subtotal' => 2400]);
    });

    it('stores each applied discount on its item', function () {
        $catalogue = placeReferenceCatalogue();

        $orderId = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated()->json('data.id');

        $category = 'Electronics −10%';
        $loyalty = 'Loyal customer −5%';

        expect(placeStoredDiscounts($orderId, $catalogue['usbC']->id))->toBe([
            ['rule_key' => 'category', 'label' => $category, 'scope' => DiscountScope::Line, 'amount' => 1200],
            ['rule_key' => 'loyalty', 'label' => $loyalty, 'scope' => DiscountScope::Order, 'amount' => 540],
        ])
            ->and(placeStoredDiscounts($orderId, $catalogue['headphones']->id))->toBe([
                ['rule_key' => 'category', 'label' => $category, 'scope' => DiscountScope::Line, 'amount' => 2000],
                ['rule_key' => 'loyalty', 'label' => $loyalty, 'scope' => DiscountScope::Order, 'amount' => 900],
            ])
            ->and(placeStoredDiscounts($orderId, $catalogue['notebook']->id))->toBe([
                ['rule_key' => 'loyalty', 'label' => $loyalty, 'scope' => DiscountScope::Order, 'amount' => 75],
            ]);
    });

    it('persists the reference cart totals exactly: order 28785, Vendor A 11685, Vendor B 17100', function () {
        $catalogue = placeReferenceCatalogue();

        $orderId = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated()->json('data.id');

        $order = Order::with('subOrders.items')->findOrFail($orderId);
        $subOrders = $order->subOrders->sortBy('vendor_id')->values();
        $items = $subOrders->flatMap(fn (SubOrder $subOrder) => $subOrder->items)->keyBy('product_id');
        $line = fn (Product $product): array => $items[$product->id]->only(['vendor_id', 'quantity', 'unit_price', 'line_subtotal', 'discount_total', 'line_total']);

        expect($order->only(['customer_id', 'currency', 'subtotal', 'discount_total', 'total']))->toBe([
            'customer_id' => $catalogue['customer']->id,
            'currency' => 'USD',
            'subtotal' => 33500,
            'discount_total' => 4715,
            'total' => 28785,
        ])
            ->and($subOrders->map->only(['vendor_id', 'subtotal', 'discount_total', 'total'])->all())->toBe([
                ['vendor_id' => 1, 'subtotal' => 13500, 'discount_total' => 1815, 'total' => 11685],
                ['vendor_id' => 2, 'subtotal' => 20000, 'discount_total' => 2900, 'total' => 17100],
            ])
            ->and($line($catalogue['usbC']))->toBe(['vendor_id' => 1, 'quantity' => 12, 'unit_price' => 1000, 'line_subtotal' => 12000, 'discount_total' => 1740, 'line_total' => 10260])
            ->and($line($catalogue['headphones']))->toBe(['vendor_id' => 2, 'quantity' => 2, 'unit_price' => 10000, 'line_subtotal' => 20000, 'discount_total' => 2900, 'line_total' => 17100])
            ->and($line($catalogue['notebook']))->toBe(['vendor_id' => 1, 'quantity' => 3, 'unit_price' => 500, 'line_subtotal' => 1500, 'discount_total' => 75, 'line_total' => 1425]);
    });

    it('returns the reference cart with 201 and the exact cents', function () {
        $catalogue = placeReferenceCatalogue();

        $response = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated();

        $order = Order::findOrFail($response->json('data.id'));
        $subOrderIds = SubOrder::query()->where('order_id', $order->id)->orderBy('vendor_id')->pluck('id')->all();
        $category = fn (int $amount): array => ['rule_key' => 'category', 'label' => 'Electronics −10%', 'scope' => 'line', 'amount' => $amount];
        $loyalty = fn (int $amount): array => ['rule_key' => 'loyalty', 'label' => 'Loyal customer −5%', 'scope' => 'order', 'amount' => $amount];
        $electronics = ['slug' => 'electronics', 'name' => 'Electronics'];

        // placed_at's exact format is checked in ShowOrderTest; here it is taken from the response.
        $response->assertExactJson(['data' => [
            'id' => $order->id,
            'placed_at' => $response->json('data.placed_at'),
            'customer' => ['id' => $catalogue['customer']->id, 'name' => 'Dana Loyal'],
            'currency' => 'USD',
            'subtotal' => 33500,
            'discount_total' => 4715,
            'total' => 28785,
            'discounts' => [$category(3200), $loyalty(1515)],
            'sub_orders' => [
                [
                    'id' => $subOrderIds[0],
                    'vendor' => ['id' => 1, 'name' => 'Vendor A'],
                    'status' => 'pending',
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
                    'id' => $subOrderIds[1],
                    'vendor' => ['id' => 2, 'name' => 'Vendor B'],
                    'status' => 'pending',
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

    it('queues one NotifyVendorJob per sub-order, never per item, each carrying its own sub-order', function () {
        $catalogue = placeReferenceCatalogue();

        // 3 items from 2 vendors: exactly 2 jobs.
        $orderId = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated()->json('data.id');

        $subOrderIds = SubOrder::query()->where('order_id', $orderId)->orderBy('id')->pluck('id')->all();

        Queue::assertPushed(NotifyVendorJob::class, 2);
        Queue::assertPushed(
            NotifyVendorJob::class,
            fn (NotifyVendorJob $job): bool => $job->subOrder->order_id === $orderId,
        );

        $pushedIds = Queue::pushed(NotifyVendorJob::class)
            ->map(fn (NotifyVendorJob $job): int => $job->subOrder->id)
            ->sort()
            ->values()
            ->all();

        expect($subOrderIds)->toHaveCount(2)
            ->and($pushedIds)->toBe($subOrderIds);
    });

    it('applies all three rule types in one order: quantity on one line, category on another, loyalty across both', function () {
        $catalogue = placeReferenceCatalogue();

        // Notebook 10 × 500 = 5000 (Vendor A by the tie-break): quantity −250 → 4750; stationery has no category discount.
        // Headphones 1 × 10000 (Vendor B): category −1000 → 9000; one unit is below the quantity threshold.
        // Loyalty: percentOf(13750, 500) = 687.5 → 688. allocate(688, [4750, 9000]): exact 237.67 and 450.33,
        // floors [237, 450], and the leftover cent goes to the larger remainder (Notebook) → [238, 450].
        $response = postJson('/api/orders', [
            'customer_id' => $catalogue['customer']->id,
            'items' => [
                ['product_id' => $catalogue['notebook']->id, 'quantity' => 10],
                ['product_id' => $catalogue['headphones']->id, 'quantity' => 1],
            ],
        ])->assertCreated();

        $order = $response->json('data');
        $notebook = $order['sub_orders'][0]['items'][0];
        $headphones = $order['sub_orders'][1]['items'][0];

        $quantity = ['rule_key' => 'quantity', 'label' => '10+ units −5%', 'scope' => DiscountScope::Line];
        $category = ['rule_key' => 'category', 'label' => 'Electronics −10%', 'scope' => DiscountScope::Line];
        $loyalty = ['rule_key' => 'loyalty', 'label' => 'Loyal customer −5%', 'scope' => DiscountScope::Order];
        $stored = fn (array $rule, int $amount): array => [...$rule, 'amount' => $amount];
        $json = fn (array $rule, int $amount): array => [...$rule, 'scope' => $rule['scope']->value, 'amount' => $amount];
        $pick = fn (array $row, string ...$keys): array => array_map(fn (string $key): mixed => $row[$key], array_combine($keys, $keys));

        expect($pick($order, 'subtotal', 'discount_total', 'total'))->toBe(['subtotal' => 15000, 'discount_total' => 1938, 'total' => 13062])
            // Grouped by rule_key and label, in order of first appearance; sub-orders by vendor id, so Notebook's rows come first.
            ->and($order['discounts'])->toBe([$json($quantity, 250), $json($loyalty, 688), $json($category, 1000)])
            ->and(array_column($order['sub_orders'], 'vendor'))->toBe([
                ['id' => 1, 'name' => 'Vendor A'],
                ['id' => 2, 'name' => 'Vendor B'],
            ])
            ->and($pick($order['sub_orders'][0], 'subtotal', 'discount_total', 'total'))->toBe(['subtotal' => 5000, 'discount_total' => 488, 'total' => 4512])
            ->and($pick($order['sub_orders'][1], 'subtotal', 'discount_total', 'total'))->toBe(['subtotal' => 10000, 'discount_total' => 1450, 'total' => 8550])
            ->and($order['sub_orders'][0]['items'])->toHaveCount(1)
            ->and($order['sub_orders'][1]['items'])->toHaveCount(1)
            ->and($notebook['product']['id'])->toBe($catalogue['notebook']->id)
            ->and($pick($notebook, 'quantity', 'unit_price', 'line_subtotal', 'discount_total', 'line_total'))
            ->toBe(['quantity' => 10, 'unit_price' => 500, 'line_subtotal' => 5000, 'discount_total' => 488, 'line_total' => 4512])
            ->and($notebook['discounts'])->toBe([$json($quantity, 250), $json($loyalty, 238)])
            ->and($headphones['product']['id'])->toBe($catalogue['headphones']->id)
            ->and($pick($headphones, 'quantity', 'unit_price', 'line_subtotal', 'discount_total', 'line_total'))
            ->toBe(['quantity' => 1, 'unit_price' => 10000, 'line_subtotal' => 10000, 'discount_total' => 1450, 'line_total' => 8550])
            ->and($headphones['discounts'])->toBe([$json($category, 1000), $json($loyalty, 450)])
            ->and(placeStoredDiscounts($order['id'], $catalogue['notebook']->id))->toBe([$stored($quantity, 250), $stored($loyalty, 238)])
            ->and(placeStoredDiscounts($order['id'], $catalogue['headphones']->id))->toBe([$stored($category, 1000), $stored($loyalty, 450)]);
    });

    it('applies the quantity discount from the 10th unit of a line, not the 9th', function (int $units, ?int $expectedDiscount) {
        // A new customer, so loyalty can't apply; stationery, so the category rule can't either.
        $catalogue = placeReferenceCatalogue(priorOrders: 0);

        $order = postJson('/api/orders', [
            'customer_id' => $catalogue['customer']->id,
            'items' => [['product_id' => $catalogue['notebook']->id, 'quantity' => $units]],
        ])->assertCreated()->json('data');

        $subtotal = $units * 500;
        $discount = $expectedDiscount ?? 0;
        $quantityRow = ['rule_key' => 'quantity', 'label' => '10+ units −5%', 'scope' => DiscountScope::Line, 'amount' => $discount];

        expect(placeStoredDiscounts($order['id'], $catalogue['notebook']->id))->toBe($expectedDiscount === null ? [] : [$quantityRow])
            ->and($order['sub_orders'][0]['items'][0]['discounts'])->toBe($expectedDiscount === null ? [] : [[...$quantityRow, 'scope' => 'line']])
            ->and($order['subtotal'])->toBe($subtotal)
            ->and($order['discount_total'])->toBe($discount)
            ->and($order['total'])->toBe($subtotal - $discount);
    })->with([
        '9 units: below the threshold, no discount' => [9, null],
        '10 units: at the threshold, 5% of 5000' => [10, 250],
        '11 units: above the threshold, 5% of 5500' => [11, 275],
    ]);

    it('splits an order discount with a leftover cent exactly across vendor sub-orders', function () {
        // Loyalty at 3.33%: percentOf(3000, 333) = 100, split [34, 33, 33] over three equal lines.
        config(['discounts.loyalty.basis_points' => 333]);
        placeVendors();
        $category = Category::factory()->create(['slug' => 'misc']);
        $first = placeProduct('First', $category, [1 => 1000]);
        $second = placeProduct('Second', $category, [1 => 1000]);
        $third = placeProduct('Third', $category, [2 => 1000]);
        $customer = Customer::factory()->create();
        Order::factory()->count(3)->for($customer)->create();

        $order = postJson('/api/orders', [
            'customer_id' => $customer->id,
            'items' => [
                ['product_id' => $first->id, 'quantity' => 1],
                ['product_id' => $second->id, 'quantity' => 1],
                ['product_id' => $third->id, 'quantity' => 1],
            ],
        ])->assertCreated()->json('data');

        expect($order['discount_total'])->toBe(100)
            ->and($order['total'])->toBe(2900)
            ->and(array_map(fn (array $subOrder): int => $subOrder['total'], $order['sub_orders']))->toBe([1933, 967])
            ->and(array_map(fn (array $item): int => $item['line_total'], $order['sub_orders'][0]['items']))->toBe([966, 967])
            ->and($order['discounts'])->toBe([
                ['rule_key' => 'loyalty', 'label' => 'Loyal customer −3.33%', 'scope' => 'order', 'amount' => 100],
            ]);
    });

    it('persists every sub-order as pending until its vendor is notified', function () {
        $catalogue = placeReferenceCatalogue();

        $response = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated();

        $statuses = SubOrder::query()->where('order_id', $response->json('data.id'))->orderBy('id')->pluck('status')->all();

        expect($statuses)->toBe([SubOrderStatus::Pending, SubOrderStatus::Pending])
            ->and(array_column($response->json('data.sub_orders'), 'status'))->toBe(['pending', 'pending']);
    });

    it('keeps the order\'s product, category and vendor names when the catalogue changes (D-29)', function () {
        $catalogue = placeReferenceCatalogue();
        $placed = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated()->json('data');
        $usbC = $placed['sub_orders'][0]['items'][0];

        $catalogue['usbC']->update(['name' => 'USB-C cable 2m']);
        Category::query()->whereKey($catalogue['usbC']->category_id)->update(['slug' => 'cables', 'name' => 'Cables']);
        Vendor::query()->whereKey($placed['sub_orders'][0]['vendor']['id'])->update(['name' => 'Vendor A Ltd']);

        $shown = getJson("/api/orders/{$placed['id']}")->assertOk()->json('data');

        expect($shown)->toBe($placed)
            ->and($shown['sub_orders'][0]['vendor']['name'])->toBe('Vendor A')
            ->and($shown['sub_orders'][0]['items'][0]['product'])->toBe($usbC['product'])
            ->and($usbC['product']['category'])->toBe(['slug' => 'electronics', 'name' => 'Electronics'])
            ->and($shown['sub_orders'][0]['items'][0]['discounts'][0]['label'])->toBe('Electronics −10%');
    });

    it('keeps the order\'s prices when an offer changes after it was placed', function () {
        $catalogue = placeReferenceCatalogue();
        $placed = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated()->json('data');

        VendorOffer::query()->where('product_id', $catalogue['usbC']->id)->update(['price' => 5000]);
        VendorOffer::query()->where('product_id', $catalogue['headphones']->id)->where('vendor_id', 2)->delete();

        $shown = getJson("/api/orders/{$placed['id']}")->assertOk()->json('data');

        expect($shown)->toBe($placed)
            ->and($shown['sub_orders'][0]['items'][0]['unit_price'])->toBe(1000)
            ->and($shown['sub_orders'][1]['vendor']['id'])->toBe(2)
            ->and($shown['total'])->toBe(28785);
    });

    it('counts only prior orders for loyalty: the third order gets no loyalty discount', function () {
        $catalogue = placeReferenceCatalogue(priorOrders: 2);

        $order = postJson('/api/orders', placeReferencePayload($catalogue))->assertCreated()->json('data');

        $loyaltyRows = OrderItemDiscount::query()
            ->whereHas('orderItem.subOrder', fn (Builder $query): Builder => $query->where('order_id', $order['id']))
            ->where('rule_key', 'loyalty')
            ->count();

        // D-18: 2 prior orders, so only stage 1 applies: 33500 − 3200 = 30300.
        expect($order['discount_total'])->toBe(3200)
            ->and($order['total'])->toBe(30300)
            ->and(array_column($order['discounts'], 'rule_key'))->toBe(['category'])
            ->and($loyaltyRows)->toBe(0);
    });

    it('gives the loyalty discount on the order after the third', function () {
        $catalogue = placeReferenceCatalogue(priorOrders: 2);
        $payload = placeReferencePayload($catalogue);

        postJson('/api/orders', $payload)->assertCreated()->assertJsonPath('data.total', 30300);

        postJson('/api/orders', $payload)->assertCreated()->assertJsonPath('data.total', 28785);
    });
});
