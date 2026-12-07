<?php

declare(strict_types=1);

use App\Enums\SubOrderStatus;
use App\Jobs\NotifyVendorJob;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\SubOrder;
use App\Models\Vendor;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Facades\Log;

use function Pest\Laravel\freezeSecond;
use function Pest\Laravel\travel;

/**
 * A persisted, pending sub-order for "Vendor A" worth 11685 cents, with 2 items (12 and 3 units, so an
 * item count can't be confused with a unit count).
 */
function notifySubOrder(): SubOrder
{
    $subOrder = SubOrder::factory()
        ->for(Order::factory()->withoutSubOrders())
        ->for(Vendor::factory()->state(['name' => 'Vendor A']))
        ->create(['subtotal' => 13500, 'discount_total' => 1815, 'total' => 11685]);

    OrderItem::factory()->for($subOrder)->create(['quantity' => 12]);
    OrderItem::factory()->for($subOrder)->create(['quantity' => 3]);

    return $subOrder;
}

/**
 * The context NotifyVendorJob must log, compared strictly and regardless of key order.
 *
 * @param  array<string, mixed>  $expected
 */
function notifyContextMatches(mixed $context, array $expected): bool
{
    if (! is_array($context)) {
        return false;
    }

    ksort($context);
    ksort($expected);

    return $context === $expected;
}

describe('NotifyVendorJob', function () {
    it('logs the vendor notification with the sub-order context', function () {
        $subOrder = notifySubOrder();
        $log = Log::spy();

        (new NotifyVendorJob($subOrder))->handle();

        $expected = [
            'order_id' => $subOrder->order_id,
            'sub_order_id' => $subOrder->id,
            'vendor_id' => $subOrder->vendor_id,
            'vendor_name' => 'Vendor A',
            'item_count' => 2,
            'total' => 11685,
        ];

        $log->shouldHaveReceived('info')
            ->once()
            ->withArgs(fn (string $message, mixed $context = null): bool => $message === 'Vendor notified of sub-order'
                && notifyContextMatches($context, $expected));
    });

    it('logs the vendor name stored on the sub-order, even after the vendor is renamed (D-29)', function () {
        $subOrder = notifySubOrder();
        Vendor::query()->whereKey($subOrder->vendor_id)->update(['name' => 'Vendor A Ltd']);
        $log = Log::spy();

        (new NotifyVendorJob($subOrder))->handle();

        $log->shouldHaveReceived('info')
            ->once()
            ->withArgs(fn (string $message, mixed $context = null): bool => is_array($context)
                && $context['vendor_name'] === 'Vendor A');
    });

    it('marks the sub-order notified', function () {
        $subOrder = notifySubOrder();

        (new NotifyVendorJob($subOrder))->handle();

        expect($subOrder->refresh()->status)->toBe(SubOrderStatus::Notified);
    });

    it('does nothing on a second run: no second log line and no further write', function () {
        freezeSecond();
        $subOrder = notifySubOrder();
        // A separate copy loaded before the first run, still pending in memory: a retry must reload.
        $stale = SubOrder::findOrFail($subOrder->id);
        $log = Log::spy();

        (new NotifyVendorJob($subOrder))->handle();
        $notifiedAt = $subOrder->refresh()->updated_at;

        travel(5)->minutes();
        (new NotifyVendorJob($stale))->handle();

        $after = $subOrder->refresh();

        $log->shouldHaveReceived('info')->once();
        expect($after->status)->toBe(SubOrderStatus::Notified)
            ->and($after->updated_at?->equalTo($notifiedAt))->toBeTrue();
    });

    it('does not log for a sub-order that is already notified', function () {
        $subOrder = SubOrder::factory()->notified()->create();
        $log = Log::spy();

        (new NotifyVendorJob($subOrder))->handle();

        $log->shouldNotHaveReceived('info');
        expect($subOrder->refresh()->status)->toBe(SubOrderStatus::Notified);
    });

    it('is a queued job retried 3 times with a 10 then 60 second backoff', function () {
        $job = new NotifyVendorJob(SubOrder::factory()->create());

        expect($job)->toBeInstanceOf(ShouldQueue::class)
            ->and($job->tries)->toBe(3)
            ->and($job->backoff)->toBe([10, 60]);
    });
});
