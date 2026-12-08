<?php

declare(strict_types=1);

use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Carbon\CarbonInterface;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/*
| Feature tests boot the Laravel app and get a fresh database per test.
| Unit tests stay plain PHPUnit test cases (no framework, no database).
*/

pest()->extend(TestCase::class)
    ->use(RefreshDatabase::class)
    ->in('Feature');

/*
| Shared Feature-test fixtures. They need the database, so only tests in tests/Feature call them.
*/

/** Vendors with fixed ids 1 (Vendor A), 2 (Vendor B), …, so the last-resort tie-break by lowest vendor id is explicit. */
function createVendors(int $count = 3): void
{
    for ($id = 1; $id <= $count; $id++) {
        Vendor::factory()->create(['id' => $id, 'name' => 'Vendor '.chr(64 + $id)]);
    }
}

/**
 * A product with one offer per entry in `$prices`, inserted in that order.
 *
 * @param  array<int, int>  $prices  vendor id => price in cents
 * @param  array<int, CarbonInterface>  $changedAt  vendor id => when that vendor set its price (default: the factory's fixed time)
 */
function productWithOffers(array $prices, array $changedAt = [], ?Category $category = null, ?string $name = null): Product
{
    $factory = $category === null ? Product::factory() : Product::factory()->for($category);
    $product = $factory->create($name === null ? [] : ['name' => $name]);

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
 * The reference cart's catalogue from .claude/rules/30-discount-engine.md: USB-C at A 1000 / B 1100 / C 1200,
 * Headphones at A 10500 / B 10000, Notebook at C 500 / A 500 (a tie that vendor A wins on id). The customer
 * has `$priorOrders` orders already; 3 makes them loyal.
 *
 * @return array{customer: Customer, usbC: Product, headphones: Product, notebook: Product}
 */
function referenceCatalogue(int $priorOrders = 3): array
{
    // Vendors first: the prior orders' factories create vendors of their own.
    createVendors();
    $electronics = Category::factory()->create(['name' => 'Electronics', 'slug' => 'electronics']);
    $stationery = Category::factory()->create(['name' => 'Stationery', 'slug' => 'stationery']);

    $usbC = productWithOffers([1 => 1000, 2 => 1100, 3 => 1200], category: $electronics, name: 'USB-C cable');
    $headphones = productWithOffers([1 => 10500, 2 => 10000], category: $electronics, name: 'Headphones');
    $notebook = productWithOffers([3 => 500, 1 => 500], category: $stationery, name: 'Notebook');

    $customer = Customer::factory()->create(['name' => 'Dana Loyal']);

    if ($priorOrders > 0) {
        Order::factory()->count($priorOrders)->for($customer)->create();
    }

    return ['customer' => $customer, 'usbC' => $usbC, 'headphones' => $headphones, 'notebook' => $notebook];
}

/**
 * The reference cart: 12 × USB-C, 2 × Headphones, 3 × Notebook.
 *
 * @param  array{customer: Customer, usbC: Product, headphones: Product, notebook: Product}  $catalogue
 * @return array{customer_id: int, items: list<array{product_id: int, quantity: int}>}
 */
function referencePayload(array $catalogue): array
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
