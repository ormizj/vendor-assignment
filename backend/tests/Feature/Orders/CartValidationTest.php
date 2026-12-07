<?php

declare(strict_types=1);

use App\Models\Customer;
use App\Models\Product;
use App\Models\VendorOffer;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

use function Pest\Laravel\postJson;

/*
| Both cart endpoints share one CartRequest (docs/BACKEND-ARCHITECTURE.md §5.1), so every invalid cart
| is run against both. To run only the quote endpoint, drop the 'order' row of this dataset.
*/
dataset('cart endpoints', [
    'quote' => '/api/cart/quote',
    'order' => '/api/orders',
]);

/**
 * The ids an invalid payload is built from: a real customer, a product with an offer, and a product
 * with no offer.
 *
 * @return array{customer: int, offered: int, offerless: int}
 */
function validationCatalogue(): array
{
    $offered = Product::factory()->create();
    VendorOffer::factory()->for($offered)->create(['price' => 1000]);

    return [
        'customer' => Customer::factory()->create()->id,
        'offered' => $offered->id,
        'offerless' => Product::factory()->create()->id,
    ];
}

/** @return array<string, int> */
function validationRowCounts(): array
{
    return collect(['orders', 'sub_orders', 'order_items', 'order_item_discounts', 'jobs'])
        ->mapWithKeys(fn (string $table): array => [$table => DB::table($table)->count()])
        ->all();
}

describe('Cart validation', function () {
    it('rejects an invalid cart with 422 on the offending field, writing nothing and queueing nothing', function (
        string $endpoint,
        Closure $payload,
        string $errorKey,
        ?string $message,
    ) {
        Queue::fake();
        $ids = validationCatalogue();

        $response = postJson($endpoint, $payload($ids))
            ->assertUnprocessable()
            ->assertJsonStructure(['message', 'errors']);

        $errors = $response->json('errors');

        expect($errors)->toBeArray()
            ->and(array_keys($errors))->toContain($errorKey);

        if ($message !== null) {
            // `bail` on product_id: each bad product id gets exactly one message.
            expect($errors[$errorKey])->toBe([$message]);
        }

        expect(validationRowCounts())->toBe([
            'orders' => 0,
            'sub_orders' => 0,
            'order_items' => 0,
            'order_item_discounts' => 0,
            'jobs' => 0,
        ]);
        Queue::assertNothingPushed();
    })->with('cart endpoints')->with([
        'unknown product' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => 999999, 'quantity' => 1]]],
            'items.0.product_id',
            'The selected items.0.product_id is invalid.',
        ],
        'product with no offers' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offerless'], 'quantity' => 1]]],
            'items.0.product_id',
            'The product has no available offer.',
        ],
        'product with no offers after a valid line' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [
                ['product_id' => $ids['offered'], 'quantity' => 1],
                ['product_id' => $ids['offerless'], 'quantity' => 1],
            ]],
            'items.1.product_id',
            'The product has no available offer.',
        ],
        'duplicate product' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [
                ['product_id' => $ids['offered'], 'quantity' => 6],
                ['product_id' => $ids['offered'], 'quantity' => 5],
            ]],
            'items.1.product_id',
            'The items.1.product_id field has a duplicate value.',
        ],
        'quantity 0' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => 0]]],
            'items.0.quantity',
            null,
        ],
        'quantity 10000, above the 9999 cap' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => 10000]]],
            'items.0.quantity',
            null,
        ],
        'quantity "abc"' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => 'abc']]],
            'items.0.quantity',
            null,
        ],
        'quantity 1.5' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => 1.5]]],
            'items.0.quantity',
            null,
        ],
        'empty items' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => []],
            'items',
            null,
        ],
        'missing items' => [
            fn (array $ids): array => ['customer_id' => $ids['customer']],
            'items',
            null,
        ],
        'unknown customer_id' => [
            fn (array $ids): array => ['customer_id' => 999999, 'items' => [['product_id' => $ids['offered'], 'quantity' => 1]]],
            'customer_id',
            null,
        ],
        'missing customer_id' => [
            fn (array $ids): array => ['items' => [['product_id' => $ids['offered'], 'quantity' => 1]]],
            'customer_id',
            null,
        ],
    ]);

    it('accepts quantities at the bounds of 1 and 9999', function (string $endpoint, int $quantity) {
        Queue::fake();
        $ids = validationCatalogue();

        postJson($endpoint, [
            'customer_id' => $ids['customer'],
            'items' => [['product_id' => $ids['offered'], 'quantity' => $quantity]],
        ])->assertSuccessful();
    })->with('cart endpoints')->with([
        'minimum: 1' => [1],
        'maximum: 9999' => [9999],
    ]);

    it('flags every copy of a repeated product id, not just the second', function (string $endpoint) {
        Queue::fake();
        $ids = validationCatalogue();

        $errors = postJson($endpoint, ['customer_id' => $ids['customer'], 'items' => [
            ['product_id' => $ids['offered'], 'quantity' => 6],
            ['product_id' => $ids['offered'], 'quantity' => 5],
        ]])->assertUnprocessable()->json('errors');

        expect($errors)->toBe([
            'items.0.product_id' => ['The items.0.product_id field has a duplicate value.'],
            'items.1.product_id' => ['The items.1.product_id field has a duplicate value.'],
        ]);
    })->with('cart endpoints');
});
