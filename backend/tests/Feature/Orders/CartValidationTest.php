<?php

declare(strict_types=1);

use App\Actions\QuoteCart;
use App\Http\Requests\CartRequest;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\VendorOffer;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

use function Pest\Laravel\call;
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
            // `bail` on customer_id, items, product_id and quantity: each bad value gets exactly one message.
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
        // Only JSON integers count as ids and quantities (D-37). Laravel's default `integer` rule, built for
        // HTML forms, would take each of these: `true` as 1, "12" as 12 and 12.0 as 12.
        'quantity as the string "12"' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => '12']]],
            'items.0.quantity',
            'The items.0.quantity field must be an integer.',
        ],
        'quantity as true' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => true]]],
            'items.0.quantity',
            'The items.0.quantity field must be an integer.',
        ],
        // A numeric string that is also out of range fails min or max too; bail keeps it to one message.
        'quantity as the string "0"' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => '0']]],
            'items.0.quantity',
            'The items.0.quantity field must be an integer.',
        ],
        'quantity as the string "10000"' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => '10000']]],
            'items.0.quantity',
            'The items.0.quantity field must be an integer.',
        ],
        'product_id as a numeric string' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => (string) $ids['offered'], 'quantity' => 1]]],
            'items.0.product_id',
            'The items.0.product_id field must be an integer.',
        ],
        'product_id as true' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => [['product_id' => true, 'quantity' => 1]]],
            'items.0.product_id',
            'The items.0.product_id field must be an integer.',
        ],
        'customer_id as a numeric string' => [
            fn (array $ids): array => ['customer_id' => (string) $ids['customer'], 'items' => [['product_id' => $ids['offered'], 'quantity' => 1]]],
            'customer_id',
            'The customer id field must be an integer.',
        ],
        'customer_id as true' => [
            fn (array $ids): array => ['customer_id' => true, 'items' => [['product_id' => $ids['offered'], 'quantity' => 1]]],
            'customer_id',
            'The customer id field must be an integer.',
        ],
        'items as a JSON object instead of a list' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => ['first' => ['product_id' => $ids['offered'], 'quantity' => 1]]],
            'items',
            'The items field must be a list.',
        ],
        'items as a string' => [
            fn (array $ids): array => ['customer_id' => $ids['customer'], 'items' => 'abc'],
            'items',
            'The items field must be an array.',
        ],
    ]);

    it('rejects a quantity sent as the JSON number 12.0', function (string $endpoint) {
        Queue::fake();
        $ids = validationCatalogue();

        // Raw JSON, because json_encode(12.0) writes 12 unless asked to keep the fraction. 12.0 decodes to a
        // PHP float, which Laravel's default `integer` rule would take as 12 (D-37).
        $body = '{"customer_id": '.$ids['customer'].', "items": [{"product_id": '.$ids['offered'].', "quantity": 12.0}]}';

        $response = call('POST', $endpoint, server: [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ], content: $body);

        $response->assertUnprocessable();
        expect($response->json('errors'))->toBe(['items.0.quantity' => ['The items.0.quantity field must be an integer.']])
            ->and(validationRowCounts())->toBe([
                'orders' => 0,
                'sub_orders' => 0,
                'order_items' => 0,
                'order_item_discounts' => 0,
                'jobs' => 0,
            ]);
    })->with('cart endpoints');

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

/**
 * A cart of `$lines` distinct lines naming products that don't exist: each line fails on its own, so a test
 * can check the line-count rule without creating hundreds of products.
 *
 * @return array{customer_id: int, items: list<array{product_id: int, quantity: int}>}
 */
function lineCapPayload(int $lines): array
{
    return [
        'customer_id' => Customer::factory()->create()->id,
        'items' => array_map(fn (int $i): array => ['product_id' => 1_000_000 + $i, 'quantity' => 1], range(1, $lines)),
    ];
}

describe('Cart line cap (D-34)', function () {
    it('rejects a cart of more than 500 lines with 422 on items', function (string $endpoint) {
        Queue::fake();

        $errors = postJson($endpoint, lineCapPayload(CartRequest::MAX_LINES + 1))
            ->assertUnprocessable()
            ->json('errors');

        expect($errors['items'] ?? null)->toBe(['The items field must not have more than 500 items.'])
            ->and(validationRowCounts())->toBe([
                'orders' => 0,
                'sub_orders' => 0,
                'order_items' => 0,
                'order_item_discounts' => 0,
                'jobs' => 0,
            ]);
        Queue::assertNothingPushed();
    })->with('cart endpoints');

    it('accepts 500 lines as far as the line count goes', function (string $endpoint) {
        Queue::fake();

        // The unknown products still fail one by one; only the count is under test here.
        $errors = postJson($endpoint, lineCapPayload(CartRequest::MAX_LINES))
            ->assertUnprocessable()
            ->json('errors');

        expect($errors)->not->toHaveKey('items')
            ->and($errors)->toHaveKey('items.499.product_id');
    })->with('cart endpoints');
});

/**
 * A loyal customer (the loyalty split is the largest multiplication) and one product at the given price.
 *
 * @return array{customer: int, product: int}
 */
function subtotalCapCatalogue(int $price): array
{
    $customer = Customer::factory()->create();
    Order::factory()->count(3)->for($customer)->create();
    $product = Product::factory()->for(Category::factory()->create(['slug' => 'misc']))->create();
    VendorOffer::factory()->for($product)->create(['price' => $price]);

    return ['customer' => $customer->id, 'product' => $product->id];
}

describe('Order subtotal cap (D-28)', function () {
    it('rejects a cart over $999,999.99 with 422 on items, writing nothing', function (string $endpoint, int $price, int $quantity) {
        Queue::fake();
        $ids = subtotalCapCatalogue($price);
        $before = validationRowCounts();

        postJson($endpoint, ['customer_id' => $ids['customer'], 'items' => [
            ['product_id' => $ids['product'], 'quantity' => $quantity],
        ]])->assertUnprocessable()->assertJsonPath('errors', ['items' => [QuoteCart::MAX_SUBTOTAL_MESSAGE]]);

        expect(validationRowCounts())->toBe($before);
        Queue::assertNothingPushed();
    })->with('cart endpoints')->with([
        // Before the cap this overflowed PHP_INT_MAX inside Money::allocate, even after the 5% quantity
        // discount: 949,905,000 × 18,998,100,000 ≈ 1.8 × 10^19. A 500, not a 422.
        '9999 × $20,000' => [2_000_000, 9999],
        'one cent over' => [100_000_000, 1],
    ]);

    it('prices a cart of exactly $999,999.99 to the cent', function (string $endpoint) {
        Queue::fake();
        $ids = subtotalCapCatalogue(11_111_111);

        // 9 × 11,111,111 = 99,999,999; loyalty 5% = 4,999,999.95, so 5,000,000 (half up); total 94,999,999.
        postJson($endpoint, ['customer_id' => $ids['customer'], 'items' => [
            ['product_id' => $ids['product'], 'quantity' => 9],
        ]])->assertSuccessful()
            ->assertJsonPath('data.subtotal', QuoteCart::MAX_SUBTOTAL)
            ->assertJsonPath('data.discount_total', 5_000_000)
            ->assertJsonPath('data.total', 94_999_999);
    })->with('cart endpoints');
});
