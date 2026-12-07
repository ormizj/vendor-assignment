<?php

declare(strict_types=1);

use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Carbon\CarbonInterface;

use function Pest\Laravel\getJson;

/** Vendors with fixed ids 1..3, so the last-resort tie-break by lowest vendor id is explicit. */
function catalogVendors(): void
{
    foreach ([1 => 'Vendor A', 2 => 'Vendor B', 3 => 'Vendor C'] as $id => $name) {
        Vendor::factory()->create(['id' => $id, 'name' => $name]);
    }
}

/**
 * @param  array<int, int>  $prices  vendor id => price in cents, inserted in this order
 * @param  array<int, CarbonInterface>  $changedAt  vendor id => when that vendor set its price (default: the factory's fixed time)
 */
function catalogProduct(string $name, Category $category, array $prices, array $changedAt = []): Product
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

describe('GET /api/products', function () {
    it('lists products in id order with their category and cheapest offer, a tie going to the vendor that set the price first', function () {
        catalogVendors();
        $electronics = Category::factory()->create(['name' => 'Electronics', 'slug' => 'electronics']);
        $stationery = Category::factory()->create(['name' => 'Stationery', 'slug' => 'stationery']);

        $cable = catalogProduct('USB-C cable', $electronics, [3 => 1200, 1 => 1000, 2 => 1100]);
        // Vendors 2 and 3 tie at 500. Vendor 3 set 500 two days ago and vendor 2 matched it yesterday, so vendor 3
        // keeps the tie: neither the lower id nor the earlier insertion (both vendor 2's) picks it, only the time.
        $notebook = catalogProduct(
            'Notebook',
            $stationery,
            [2 => 500, 3 => 500, 1 => 700],
            [2 => now()->subDay(), 3 => now()->subDays(2)],
        );
        $lamp = catalogProduct('Desk lamp', $stationery, []);

        getJson('/api/products')
            ->assertOk()
            ->assertExactJson(['data' => [
                [
                    'id' => $cable->id,
                    'name' => 'USB-C cable',
                    'category' => ['slug' => 'electronics', 'name' => 'Electronics'],
                    'best_offer' => ['vendor' => ['id' => 1, 'name' => 'Vendor A'], 'unit_price' => 1000],
                ],
                [
                    'id' => $notebook->id,
                    'name' => 'Notebook',
                    'category' => ['slug' => 'stationery', 'name' => 'Stationery'],
                    'best_offer' => ['vendor' => ['id' => 3, 'name' => 'Vendor C'], 'unit_price' => 500],
                ],
                [
                    'id' => $lamp->id,
                    'name' => 'Desk lamp',
                    'category' => ['slug' => 'stationery', 'name' => 'Stationery'],
                    'best_offer' => null,
                ],
            ]]);
    });

    it('returns best_offer as null, not missing, for a product with no offers', function () {
        Product::factory()->create();

        $product = getJson('/api/products')->assertOk()->json('data.0');

        expect($product)->toHaveKey('best_offer')
            ->and($product['best_offer'])->toBeNull();
    });

    it('returns exactly the contract keys for a product', function () {
        catalogVendors();
        catalogProduct('USB-C cable', Category::factory()->create(), [1 => 1000]);

        $product = getJson('/api/products')->assertOk()->json('data.0');

        expect(array_keys($product))->toEqualCanonicalizing(['id', 'name', 'category', 'best_offer'])
            ->and(array_keys($product['category']))->toEqualCanonicalizing(['slug', 'name'])
            ->and(array_keys($product['best_offer']))->toEqualCanonicalizing(['vendor', 'unit_price'])
            ->and(array_keys($product['best_offer']['vendor']))->toEqualCanonicalizing(['id', 'name']);
    });
});

describe('GET /api/customers', function () {
    it('lists customers in id order with their order count and loyalty, loyal from 3 prior orders', function () {
        $new = Customer::factory()->create(['name' => 'Nina New']);
        $twoOrders = Customer::factory()->create(['name' => 'Tom Two']);
        $threeOrders = Customer::factory()->create(['name' => 'Dana Loyal']);
        Order::factory()->count(2)->for($twoOrders)->create();
        Order::factory()->count(3)->for($threeOrders)->create();

        getJson('/api/customers')
            ->assertOk()
            ->assertExactJson(['data' => [
                ['id' => $new->id, 'name' => 'Nina New', 'orders_count' => 0, 'is_loyal' => false],
                ['id' => $twoOrders->id, 'name' => 'Tom Two', 'orders_count' => 2, 'is_loyal' => false],
                ['id' => $threeOrders->id, 'name' => 'Dana Loyal', 'orders_count' => 3, 'is_loyal' => true],
            ]]);
    });

    it('returns exactly the contract keys for a customer', function () {
        Customer::factory()->create();

        $customer = getJson('/api/customers')->assertOk()->json('data.0');

        expect(array_keys($customer))->toEqualCanonicalizing(['id', 'name', 'orders_count', 'is_loyal']);
    });
});
