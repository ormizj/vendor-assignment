<?php

declare(strict_types=1);

namespace App\Services;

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
 */
final readonly class OrderPlacer
{
    public function place(Quote $quote): Order
    {
        return DB::transaction(function () use ($quote): Order {
            $order = Order::create([
                'customer_id' => $quote->customer->id,
                'currency' => Money::CURRENCY,
                'subtotal' => $quote->subtotal,
                'discount_total' => $quote->discountTotal,
                'total' => $quote->total,
            ]);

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
