<?php

declare(strict_types=1);

namespace App\Services;

use App\Data\IdempotencyKey;
use App\Data\Quote;
use App\Discounts\AppliedDiscount;
use App\Enums\SubOrderStatus;
use App\Jobs\NotifyVendorJob;
use App\Models\Order;
use App\Support\Money;
use Illuminate\Support\Facades\DB;

/**
 * Persists a quote as one order, one sub-order per vendor and item price snapshots (D-04), all in one
 * transaction. Each sub-order's NotifyVendorJob is queued only if that transaction commits (D-08).
 *
 * With an Idempotency-Key, the order is inserted with createOrFirst: if an order already holds the key, the
 * unique index rejects the insert and that order is returned instead. It is not recently created, and
 * nothing else is written or queued. A sequential repeat and a concurrent one take the same path (D-38).
 */
final readonly class OrderPlacer
{
    public function place(Quote $quote, ?IdempotencyKey $idempotencyKey = null): Order
    {
        return DB::transaction(function () use ($quote, $idempotencyKey): Order {
            $attributes = [
                'customer_id' => $quote->customer->id,
                'currency' => Money::CURRENCY,
                'subtotal' => $quote->subtotal,
                'discount_total' => $quote->discountTotal,
                'total' => $quote->total,
            ];

            $order = $idempotencyKey === null
                ? Order::create($attributes)
                : Order::query()->createOrFirst(
                    ['idempotency_key' => $idempotencyKey->key],
                    [...$attributes, 'idempotency_fingerprint' => $idempotencyKey->fingerprint],
                );

            if (! $order->wasRecentlyCreated) {
                return $order; // An earlier request placed it: a replay, so write and queue nothing.
            }

            foreach ($quote->subOrders as $quotedSubOrder) {
                $subOrder = $order->subOrders()->create([
                    'vendor_id' => $quotedSubOrder->vendorId,
                    'vendor_name' => $quotedSubOrder->vendorName,
                    'status' => SubOrderStatus::Pending,
                    'subtotal' => $quotedSubOrder->subtotal,
                    'discount_total' => $quotedSubOrder->discountTotal,
                    'total' => $quotedSubOrder->total,
                ]);

                foreach ($quotedSubOrder->lines as $quotedLine) {
                    $item = $subOrder->items()->create([
                        'product_id' => $quotedLine->line->productId,
                        'product_name' => $quotedLine->line->productName,
                        'category_slug' => $quotedLine->line->categorySlug,
                        'category_name' => $quotedLine->line->categoryName,
                        'vendor_id' => $quotedLine->line->vendorId,
                        'quantity' => $quotedLine->line->quantity,
                        'unit_price' => $quotedLine->line->unitPrice,
                        'line_subtotal' => $quotedLine->line->subtotal,
                        'discount_total' => $quotedLine->discountTotal,
                        'line_total' => $quotedLine->total,
                    ]);

                    $item->discounts()->createMany(array_map(fn (AppliedDiscount $discount): array => [
                        'rule_key' => $discount->ruleKey,
                        'label' => $discount->label,
                        'scope' => $discount->scope,
                        'amount' => $discount->amount,
                    ], $quotedLine->discounts));
                }

                // One job per vendor sub-order, queued only after the commit (D-08).
                NotifyVendorJob::dispatch($subOrder)->afterCommit();
            }

            return $order;
        });
    }
}
