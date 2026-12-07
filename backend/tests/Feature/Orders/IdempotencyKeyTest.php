<?php

declare(strict_types=1);

use App\Jobs\NotifyVendorJob;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\SubOrder;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;

use function Pest\Laravel\postJson;

/*
| POST /api/orders takes an optional Idempotency-Key header (ASSESSMENTS.md D-38). A repeat with the same key
| and the same cart replays the first order; the same key with another cart is a 422. Every repeat goes
| through the same path as a concurrent one: the insert hits the unique index and the existing order is
| read back (Eloquent's createOrFirst).
*/

/**
 * Two vendors with one product each, so an order has two sub-orders and queues two jobs, and two
 * customers with no orders.
 *
 * @return array{customer: int, other_customer: int, first: int, second: int, first_offer: VendorOffer}
 */
function idempotencyCatalogue(): array
{
    $category = Category::factory()->create(['slug' => 'misc']);
    $first = Product::factory()->for($category)->create(['name' => 'First']);
    $second = Product::factory()->for($category)->create(['name' => 'Second']);
    $firstOffer = VendorOffer::factory()->for($first)->for(Vendor::factory()->create(['name' => 'Vendor A']))->create(['price' => 1000]);
    VendorOffer::factory()->for($second)->for(Vendor::factory()->create(['name' => 'Vendor B']))->create(['price' => 2000]);

    return [
        'customer' => Customer::factory()->create()->id,
        'other_customer' => Customer::factory()->create()->id,
        'first' => $first->id,
        'second' => $second->id,
        'first_offer' => $firstOffer,
    ];
}

/**
 * @param  array{customer: int, other_customer: int, first: int, second: int, first_offer: VendorOffer}  $catalogue
 * @return array{customer_id: int, items: list<array{product_id: int, quantity: int}>}
 */
function idempotencyCart(array $catalogue): array
{
    return [
        'customer_id' => $catalogue['customer'],
        'items' => [
            ['product_id' => $catalogue['first'], 'quantity' => 1],
            ['product_id' => $catalogue['second'], 'quantity' => 2],
        ],
    ];
}

/**
 * @param  array<string, mixed>  $payload
 * @return TestResponse<JsonResponse>
 */
function postWithKey(array $payload, ?string $key, string $endpoint = '/api/orders'): TestResponse
{
    return postJson($endpoint, $payload, $key === null ? [] : ['Idempotency-Key' => $key]);
}

/** @return array<string, int> */
function idempotencyRowCounts(): array
{
    return collect(['orders', 'sub_orders', 'order_items', 'order_item_discounts'])
        ->mapWithKeys(fn (string $table): array => [$table => DB::table($table)->count()])
        ->all();
}

describe('Idempotency-Key on POST /api/orders', function () {
    beforeEach(function () {
        Queue::fake();
    });

    it('places one order for two requests with the same key, and replays it the second time', function () {
        $catalogue = idempotencyCatalogue();
        $key = 'b6a8f2de-3c7e-4f4f-9a51-0c6f3c1d2e7a';

        $first = postWithKey(idempotencyCart($catalogue), $key)->assertCreated()->assertHeaderMissing('Idempotent-Replayed');
        $second = postWithKey(idempotencyCart($catalogue), $key)->assertCreated()->assertHeader('Idempotent-Replayed', 'true');

        expect($second->json('data'))->toBe($first->json('data'))
            ->and($second->json('data'))->not->toHaveKeys(['idempotency_key', 'idempotency_fingerprint'])
            ->and(idempotencyRowCounts())->toBe(['orders' => 1, 'sub_orders' => 2, 'order_items' => 2, 'order_item_discounts' => 0])
            ->and(Customer::query()->withCount('orders')->findOrFail($catalogue['customer'])->orders_count)->toBe(1);

        // One job per vendor sub-order of the one order, not a second pair for the repeat.
        Queue::assertPushed(NotifyVendorJob::class, 2);
    });

    it('replays the stored order rather than re-pricing it after an offer changes', function () {
        $catalogue = idempotencyCatalogue();

        $first = postWithKey(idempotencyCart($catalogue), 'key-1')->assertCreated();
        expect($first->json('data.total'))->toBe(5000);

        $catalogue['first_offer']->update(['price' => 1500]);

        $replay = postWithKey(idempotencyCart($catalogue), 'key-1')->assertCreated()->assertHeader('Idempotent-Replayed', 'true');
        $fresh = postWithKey(idempotencyCart($catalogue), 'key-2')->assertCreated()->assertHeaderMissing('Idempotent-Replayed');

        expect($replay->json('data.id'))->toBe($first->json('data.id'))
            ->and($replay->json('data.total'))->toBe(5000)
            ->and($fresh->json('data.total'))->toBe(5500);
    });

    it('rejects a key reused with a different cart, writing nothing and queueing nothing', function (Closure $change) {
        $catalogue = idempotencyCatalogue();
        $key = 'reused-key';

        postWithKey(idempotencyCart($catalogue), $key)->assertCreated();
        $rowsAfterFirst = idempotencyRowCounts();

        postWithKey($change(idempotencyCart($catalogue), $catalogue), $key)
            ->assertUnprocessable()
            ->assertHeaderMissing('Idempotent-Replayed')
            ->assertJsonPath('errors', ['idempotency_key' => ['This Idempotency-Key was already used with a different cart.']]);

        expect(idempotencyRowCounts())->toBe($rowsAfterFirst);
        Queue::assertPushed(NotifyVendorJob::class, 2);
    })->with([
        'another quantity' => [fn (array $cart): array => ['customer_id' => $cart['customer_id'], 'items' => [$cart['items'][0], ['product_id' => $cart['items'][1]['product_id'], 'quantity' => 3]]]],
        'another customer' => [fn (array $cart, array $catalogue): array => ['customer_id' => $catalogue['other_customer'], 'items' => $cart['items']]],
        'a line left out' => [fn (array $cart): array => ['customer_id' => $cart['customer_id'], 'items' => [$cart['items'][0]]]],
        'the same lines in another order' => [fn (array $cart): array => ['customer_id' => $cart['customer_id'], 'items' => array_reverse($cart['items'])]],
    ]);

    it('validates and prices a repeat before looking up its key, so a cart that became invalid gets a 422', function () {
        // A documented trade-off (D-38): the repeat goes through CartRequest and QuoteCart first.
        $catalogue = idempotencyCatalogue();

        postWithKey(idempotencyCart($catalogue), 'stale-key')->assertCreated();
        $catalogue['first_offer']->delete();

        postWithKey(idempotencyCart($catalogue), 'stale-key')
            ->assertUnprocessable()
            ->assertHeaderMissing('Idempotent-Replayed')
            ->assertJsonPath('errors', ['items.0.product_id' => ['The product has no available offer.']]);

        expect(Order::query()->count())->toBe(1);
    });

    it('places a new order for every request without a key', function () {
        $catalogue = idempotencyCatalogue();

        $first = postWithKey(idempotencyCart($catalogue), null)->assertCreated();
        $second = postWithKey(idempotencyCart($catalogue), null)->assertCreated()->assertHeaderMissing('Idempotent-Replayed');

        expect($second->json('data.id'))->not->toBe($first->json('data.id'))
            ->and(Order::query()->count())->toBe(2);
        Queue::assertPushed(NotifyVendorJob::class, 4);
    });

    it('places separate orders for different keys', function () {
        $catalogue = idempotencyCatalogue();

        postWithKey(idempotencyCart($catalogue), 'key-a')->assertCreated();
        postWithKey(idempotencyCart($catalogue), 'key-b')->assertCreated()->assertHeaderMissing('Idempotent-Replayed');

        expect(Order::query()->count())->toBe(2);
    });

    it('treats a blank key as no key', function () {
        $catalogue = idempotencyCatalogue();

        postWithKey(idempotencyCart($catalogue), '')->assertCreated();
        postWithKey(idempotencyCart($catalogue), '')->assertCreated()->assertHeaderMissing('Idempotent-Replayed');

        expect(Order::query()->count())->toBe(2)
            ->and(Order::query()->whereNotNull('idempotency_key')->count())->toBe(0);
    });

    it('accepts a key of up to 255 characters', function (int $length) {
        postWithKey(idempotencyCart(idempotencyCatalogue()), str_repeat('k', $length))->assertCreated();

        expect(Order::query()->count())->toBe(1);
    })->with([
        'one character' => [1],
        '255 characters, the limit' => [255],
    ]);

    it('rejects a key longer than 255 characters, writing nothing', function (int $length) {
        postWithKey(idempotencyCart(idempotencyCatalogue()), str_repeat('k', $length))
            ->assertUnprocessable()
            ->assertJsonPath('errors', ['idempotency_key' => ['The Idempotency-Key header field must not be greater than 255 characters.']]);

        expect(Order::query()->count())->toBe(0);
    })->with([
        '256 characters, one over' => [256],
        '1000 characters' => [1000],
    ]);

    it('takes the key from the header only, never from the body', function () {
        $catalogue = idempotencyCatalogue();
        $payload = idempotencyCart($catalogue) + ['idempotency_key' => 'from-the-body'];

        postWithKey($payload, null)->assertCreated();
        postWithKey($payload, null)->assertCreated()->assertHeaderMissing('Idempotent-Replayed');

        expect(Order::query()->count())->toBe(2)
            ->and(Order::query()->whereNotNull('idempotency_key')->count())->toBe(0);
    });

    it('ignores the key on the quote endpoint, which writes nothing', function () {
        $catalogue = idempotencyCatalogue();
        $other = ['customer_id' => $catalogue['customer'], 'items' => [['product_id' => $catalogue['first'], 'quantity' => 5]]];

        postWithKey(idempotencyCart($catalogue), 'quote-key', '/api/cart/quote')->assertOk()->assertHeaderMissing('Idempotent-Replayed');
        postWithKey($other, 'quote-key', '/api/cart/quote')->assertOk()->assertJsonPath('data.total', 5000);

        expect(idempotencyRowCounts())->toBe(['orders' => 0, 'sub_orders' => 0, 'order_items' => 0, 'order_item_discounts' => 0]);
    });
});

describe('Idempotency-Key when placing the order fails', function () {
    it('leaves the key unused, so a retry with it places the order', function () {
        // The real (sync) queue, as in PlaceOrderTransactionTest: a rolled-back order must leave no job behind.
        $log = Log::spy();
        $catalogue = idempotencyCatalogue();
        $failures = 1;

        // Vendor A's sub-order and its afterCommit job come first; Vendor B's sub-order then fails, once. So
        // the rollback must also drop a job that was already registered.
        SubOrder::creating(function (SubOrder $subOrder) use (&$failures): void {
            if ($subOrder->vendor_name === 'Vendor B' && $failures > 0) {
                $failures--;

                throw new RuntimeException('Simulated failure while saving Vendor B\'s sub-order.');
            }
        });

        postWithKey(idempotencyCart($catalogue), 'retry-key')->assertServerError();

        expect(idempotencyRowCounts())->toBe(['orders' => 0, 'sub_orders' => 0, 'order_items' => 0, 'order_item_discounts' => 0]);
        $log->shouldNotHaveReceived('info', ['Vendor notified of sub-order', Mockery::any()]);

        postWithKey(idempotencyCart($catalogue), 'retry-key')->assertCreated()->assertHeaderMissing('Idempotent-Replayed');

        expect(Order::query()->where('idempotency_key', 'retry-key')->count())->toBe(1);
        $log->shouldHaveReceived('info')->with('Vendor notified of sub-order', Mockery::any())->twice();
    });
});
