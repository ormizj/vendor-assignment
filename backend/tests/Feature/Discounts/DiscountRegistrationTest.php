<?php

declare(strict_types=1);

use App\Discounts\DiscountRuleInterface;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Product;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Tests\Fixtures\FakeOrderRule;

use function Pest\Laravel\postJson;

/*
| The two-link proof from docs/BACKEND-ARCHITECTURE.md §6.3. Tags are registered once at boot and
| Container::tag() only appends, so the provider is never re-registered here: link 1 checks
| config → tags, link 2 checks tags → engine → API.
*/

describe('Discount rule registration', function () {
    it('tags exactly the rule classes listed in config, in config order', function () {
        $tagged = iterator_to_array(app()->tagged('discount.rules'), false);

        expect(array_map(fn (object $rule): string => $rule::class, $tagged))->toBe(config('discounts.rules'))
            ->and($tagged)->each->toBeInstanceOf(DiscountRuleInterface::class);
    });

    it('applies a newly tagged rule in the quote with no change to the engine or the pipeline', function () {
        // A non-loyal customer and a stationery line below the quantity threshold: no production rule
        // applies, so the fake order rule is the only discount and can't be outcompeted.
        $customer = Customer::factory()->create();
        $vendor = Vendor::factory()->create(['name' => 'Vendor A']);
        $product = Product::factory()
            ->for(Category::factory()->state(['name' => 'Stationery', 'slug' => 'stationery']))
            ->create(['name' => 'Notebook']);
        VendorOffer::factory()->for($product)->for($vendor)->create(['price' => 1000]);

        app()->tag(FakeOrderRule::class, 'discount.rules');

        $quote = postJson('/api/cart/quote', [
            'customer_id' => $customer->id,
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertOk()->json('data');

        $fake = ['rule_key' => 'fake', 'label' => 'Fake −$1', 'scope' => 'order', 'amount' => 100];

        expect($quote['subtotal'])->toBe(1000)
            ->and($quote['discount_total'])->toBe(100)
            ->and($quote['total'])->toBe(900)
            ->and($quote['discounts'])->toBe([$fake])
            ->and($quote['sub_orders'][0]['items'][0]['discounts'])->toBe([$fake])
            ->and($quote['sub_orders'][0]['items'][0]['line_total'])->toBe(900);
    });

    it('does not apply the test rule unless it is tagged', function () {
        $customer = Customer::factory()->create();
        $product = Product::factory()
            ->for(Category::factory()->state(['slug' => 'stationery']))
            ->create();
        VendorOffer::factory()->for($product)->create(['price' => 1000]);

        $quote = postJson('/api/cart/quote', [
            'customer_id' => $customer->id,
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertOk()->json('data');

        expect(config('discounts.rules'))->not->toContain(FakeOrderRule::class)
            ->and($quote['discounts'])->toBe([])
            ->and($quote['total'])->toBe(1000);
    });
});
