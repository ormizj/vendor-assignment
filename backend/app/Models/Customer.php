<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\CustomerFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\WithoutTimestamps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\Config;

/**
 * @property-read int $orders_count loaded with withCount('orders')
 * @property-read bool $is_loyal
 */
#[Fillable(['name'])]
#[WithoutTimestamps]
class Customer extends Model
{
    /** @use HasFactory<CustomerFactory> */
    use HasFactory;

    /** @return HasMany<Order, $this> */
    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }

    /**
     * Customers for the picker, with the order count is_loyal needs, in id order.
     *
     * @param  Builder<self>  $query
     */
    public function scopeForPicker(Builder $query): void
    {
        $query->withCount('orders')->orderBy('id');
    }

    /**
     * The single definition of a loyal customer (ASSESSMENTS.md D-07): enough prior orders.
     * Needs withCount('orders'); strict mode throws if the count was not loaded, rather than
     * silently running a query. The order being placed never counts towards itself (D-18).
     *
     * @return Attribute<bool, never>
     */
    protected function isLoyal(): Attribute
    {
        return Attribute::get(
            fn (): bool => $this->orders_count >= Config::integer('discounts.loyalty.min_orders'),
        );
    }
}
