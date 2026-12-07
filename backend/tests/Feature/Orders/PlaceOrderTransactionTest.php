<?php

declare(strict_types=1);

use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\OrderItemDiscount;
use App\Models\Product;
use App\Models\SubOrder;
use App\Models\Vendor;
use App\Models\VendorOffer;
use Illuminate\Support\Facades\Log;

use function Pest\Laravel\postJson;

/*
| These tests use the real queue, not Queue::fake(): the fake records a job the moment it is dispatched
| and ignores afterCommit(). The test queue driver is `sync`, which honours afterCommit(): it runs the job
| when the transaction commits, and drops it on a rollback. Without afterCommit() it would run the job
| inside the transaction, so a rolled-back sub-order would still be logged as notified.
*/

/**
 * Two vendors, one product each, and a customer.
 *
 * @return array{customer_id: int, items: list<array{product_id: int, quantity: int}>}
 */
function transactionCartPayload(): array
{
    $category = Category::factory()->create();
    $items = [];

    foreach ([1 => 'Vendor A', 2 => 'Vendor B'] as $vendorId => $name) {
        Vendor::factory()->create(['id' => $vendorId, 'name' => $name]);
        $product = Product::factory()->for($category)->create();
        VendorOffer::factory()->for($product)->create(['vendor_id' => $vendorId, 'price' => 1000]);
        $items[] = ['product_id' => $product->id, 'quantity' => 1];
    }

    return ['customer_id' => Customer::factory()->create()->id, 'items' => $items];
}

describe('placing an order in one transaction', function () {
    it('notifies each vendor once the order commits', function () {
        $payload = transactionCartPayload();
        $log = Log::spy();

        postJson('/api/orders', $payload)->assertCreated();

        $log->shouldHaveReceived('info')->with('Vendor notified of sub-order', Mockery::any())->twice();
    });

    it('writes nothing and notifies no vendor when a later sub-order fails', function () {
        $payload = transactionCartPayload();
        $log = Log::spy();

        // Vendor A's sub-order, item and job come first; Vendor B's sub-order then fails mid-transaction.
        SubOrder::creating(function (SubOrder $subOrder): void {
            if ($subOrder->vendor_id === 2) {
                throw new RuntimeException('Simulated failure while saving Vendor B\'s sub-order.');
            }
        });

        postJson('/api/orders', $payload)->assertServerError();

        expect(Order::query()->count())->toBe(0)
            ->and(SubOrder::query()->count())->toBe(0)
            ->and(OrderItem::query()->count())->toBe(0)
            ->and(OrderItemDiscount::query()->count())->toBe(0);
        $log->shouldNotHaveReceived('info', ['Vendor notified of sub-order', Mockery::any()]);
    });
});
