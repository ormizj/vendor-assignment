<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Enums\SubOrderStatus;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Vendor;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

/**
 * The demo catalogue. It contains the reference cart (docs/BACKEND-ARCHITECTURE.md §7), two exact price
 * ties decided by who set the price first (D-35), a product with no offers, a loyal customer and a new
 * customer. Prices are integer cents.
 */
class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    public function run(): void
    {
        // One moment for every offer, so a tie on equal days falls to the vendor id, not to microseconds.
        $now = now()->startOfSecond()->toImmutable();

        $vendorA = Vendor::create(['name' => 'Vendor A']); // id 1
        $vendorB = Vendor::create(['name' => 'Vendor B']); // id 2
        $vendorC = Vendor::create(['name' => 'Vendor C']); // id 3

        $electronics = Category::create(['name' => 'Electronics', 'slug' => 'electronics']);
        $stationery = Category::create(['name' => 'Stationery', 'slug' => 'stationery']);
        $home = Category::create(['name' => 'Home', 'slug' => 'home']);

        $catalogue = [
            // name, category, [vendor id => [price in cents, days since the vendor set that price]]
            ['Headphones', $electronics, [$vendorA->id => [10500, 30], $vendorB->id => [10000, 20]]],
            // A tie that Vendor A set first and Vendor C matched later: A wins (ASSESSMENTS.md D-35).
            ['Notebook', $stationery, [$vendorA->id => [500, 25], $vendorC->id => [500, 5]]],
            ['USB-C cable', $electronics, [$vendorA->id => [1000, 30], $vendorB->id => [1100, 30], $vendorC->id => [1200, 30]]],
            ['Wireless mouse', $electronics, [$vendorB->id => [2900, 15], $vendorC->id => [2750, 10]]],
            // A tie that Vendor C set first and Vendor A matched later: C wins despite A's lower id (D-35).
            ['Ballpoint pens (10-pack)', $stationery, [$vendorA->id => [400, 3], $vendorB->id => [450, 20], $vendorC->id => [400, 12]]],
            ['Desk lamp', $home, [$vendorA->id => [3500, 30], $vendorC->id => [3200, 30]]],
            ['Coffee mug', $home, [$vendorB->id => [1200, 30]]],
            // No offers: listed with best_offer null, and rejected with a 422 if ordered.
            ['Wall clock', $home, []],
        ];

        $products = [];

        foreach ($catalogue as [$name, $category, $offers]) {
            $product = Product::create(['category_id' => $category->id, 'name' => $name]);

            foreach ($offers as $vendorId => [$price, $daysAgo]) {
                $product->offers()->create([
                    'vendor_id' => $vendorId,
                    'price' => $price,
                    'price_changed_at' => $now->subDays($daysAgo),
                ]);
            }

            $products[$name] = $product;
        }

        // Loyal: three prior orders, so she is loyal today (D-07). Each is one unit of a product no discount
        // rule covers, from the vendor that sells it cheapest, at that price, so it is what the API would
        // have placed. Built with factories, so seeding queues no job; the vendors were notified back then.
        $loyal = Customer::create(['name' => 'Dana Loyal']);
        $priorOrders = [
            // product, vendor, unit price in cents, days ago
            ['Notebook', $vendorA, 500, 21],
            ['Coffee mug', $vendorB, 1200, 14],
            ['Desk lamp', $vendorC, 3200, 7],
        ];

        foreach ($priorOrders as [$name, $vendor, $price, $daysAgo]) {
            $order = Order::factory()
                ->for($loyal)
                ->recycle($vendor)
                ->recycle($products[$name])
                ->create([
                    'subtotal' => $price,
                    'discount_total' => 0,
                    'total' => $price,
                    'created_at' => $now->subDays($daysAgo),
                    'updated_at' => $now->subDays($daysAgo),
                ]);
            $order->subOrders()->update(['status' => SubOrderStatus::Notified]);
        }

        Customer::create(['name' => 'Noah New']);
    }
}
