<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\SubOrderStatus;
use Database\Factories\SubOrderFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * The part of an order one vendor fulfils. Money columns are integer cents.
 *
 * @property SubOrderStatus $status cast from the string column; the notify job's idempotency flag
 */
#[Fillable(['order_id', 'vendor_id', 'vendor_name', 'status', 'subtotal', 'discount_total', 'total'])]
class SubOrder extends Model
{
    /** @use HasFactory<SubOrderFactory> */
    use HasFactory;

    /** @return BelongsTo<Order, $this> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<Vendor, $this> */
    public function vendor(): BelongsTo
    {
        return $this->belongsTo(Vendor::class);
    }

    /** @return HasMany<OrderItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'status' => SubOrderStatus::class,
            'subtotal' => 'integer',
            'discount_total' => 'integer',
            'total' => 'integer',
        ];
    }
}
