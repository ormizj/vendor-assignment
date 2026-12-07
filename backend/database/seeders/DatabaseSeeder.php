<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Vendor;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

/**
 * The demo catalogue. It contains the reference cart (docs/BACKEND-ARCHITECTURE.md §7), an exact price
 * tie, a product with no offers, a loyal customer and a new customer. Prices are integer cents.
 */
class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    public function run(): void
    {
        $vendorA = Vendor::create(['name' => 'Vendor A']); // id 1
        $vendorB = Vendor::create(['name' => 'Vendor B']); // id 2
        $vendorC = Vendor::create(['name' => 'Vendor C']); // id 3

        $electronics = Category::create(['name' => 'Electronics', 'slug' => 'electronics']);
        $stationery = Category::create(['name' => 'Stationery', 'slug' => 'stationery']);
        $home = Category::create(['name' => 'Home', 'slug' => 'home']);

        $catalogue = [
            // name, category, [vendor id => price in cents]
            ['Headphones', $electronics, [$vendorA->id => 10500, $vendorB->id => 10000]],
            // An exact tie: Vendor A wins by the lowest vendor id (ASSESSMENTS.md D-03).
            ['Notebook', $stationery, [$vendorA->id => 500, $vendorC->id => 500]],
            ['USB-C cable', $electronics, [$vendorA->id => 1000, $vendorB->id => 1100, $vendorC->id => 1200]],
            ['Wireless mouse', $electronics, [$vendorB->id => 2900, $vendorC->id => 2750]],
            ['Ballpoint pens (10-pack)', $stationery, [$vendorB->id => 450, $vendorC->id => 400]],
            ['Desk lamp', $home, [$vendorA->id => 3500, $vendorC->id => 3200]],
            ['Coffee mug', $home, [$vendorB->id => 1200]],
            // No offers: listed with best_offer null, and rejected with a 422 if ordered.
            ['Wall clock', $home, []],
        ];

        $products = [];

        foreach ($catalogue as [$name, $category, $offers]) {
            $product = Product::create(['category_id' => $category->id, 'name' => $name]);

            foreach ($offers as $vendorId => $price) {
                $product->offers()->create(['vendor_id' => $vendorId, 'price' => $price]);
            }

            $products[] = $product;
        }

        // Loyal: three prior orders, made by factories so seeding dispatches no jobs.
        $loyal = Customer::create(['name' => 'Dana Loyal']);
        Order::factory()
            ->count(3)
            ->for($loyal)
            ->recycle([$vendorA, $vendorB, $vendorC])
            ->recycle($products)
            ->create();

        Customer::create(['name' => 'Noah New']);
    }
}
