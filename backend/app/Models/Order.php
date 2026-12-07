<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\OrderFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * The customer's main order. Money columns are integer cents. An order placed with an Idempotency-Key keeps
 * the key and its cart's fingerprint (ASSESSMENTS.md D-38).
 */
#[Fillable(['customer_id', 'currency', 'subtotal', 'discount_total', 'total', 'idempotency_key', 'idempotency_fingerprint'])]
class Order extends Model
{
    /** @use HasFactory<OrderFactory> */
    use HasFactory;

    /** @return BelongsTo<Customer, $this> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    /** @return HasMany<SubOrder, $this> */
    public function subOrders(): HasMany
    {
        return $this->hasMany(SubOrder::class);
    }

    /**
     * Everything OrderResource renders, eager-loaded: used after placing an order and by
     * GET /api/orders/{id}. Strict mode turns a missed relation into an exception, never an N+1 query.
     *
     * @param  Builder<self>  $query
     */
    public function scopeWithDetails(Builder $query): void
    {
        $query->with([
            'customer',
            'subOrders' => fn ($subOrders) => $subOrders->orderBy('vendor_id'),
            'subOrders.items' => fn ($items) => $items->orderBy('id'),
            'subOrders.items.discounts' => fn ($discounts) => $discounts->orderBy('id'),
        ]);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'subtotal' => 'integer',
            'discount_total' => 'integer',
            'total' => 'integer',
        ];
    }
}
