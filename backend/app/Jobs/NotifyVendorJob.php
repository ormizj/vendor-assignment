<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Enums\SubOrderStatus;
use App\Models\SubOrder;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;

/**
 * Tells a vendor about its sub-order (ASSIGNMENT.md backend 5 and 6). The notification is simulated with a
 * log line in storage/logs/laravel.log. Idempotent: the sub-order's status records that it was sent, so a
 * retry or a duplicate job is a no-op. Delivery is at least once (docs/BACKEND-ARCHITECTURE.md §5.6).
 */
final class NotifyVendorJob implements ShouldQueue
{
    use Queueable; // Dispatchable, InteractsWithQueue, Queueable and SerializesModels

    public int $tries = 3;

    /** @var list<int> seconds before each retry */
    public array $backoff = [10, 60];

    public function __construct(
        public SubOrder $subOrder,
    ) {}

    public function handle(): void
    {
        $subOrder = SubOrder::query()
            ->with('vendor')
            ->withCount('items')
            ->findOrFail($this->subOrder->id);

        if ($subOrder->status === SubOrderStatus::Notified) {
            return;
        }

        Log::info('Vendor notified of sub-order', [
            'order_id' => $subOrder->order_id,
            'sub_order_id' => $subOrder->id,
            'vendor_id' => $subOrder->vendor_id,
            'vendor_name' => $subOrder->vendor->name,
            'item_count' => $subOrder->items_count,
            'total' => $subOrder->total, // cents
        ]);

        $subOrder->update(['status' => SubOrderStatus::Notified]);
    }
}
