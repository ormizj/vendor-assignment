<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\OrderItemFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\WithoutTimestamps;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A price and name snapshot taken when the order was placed (ASSESSMENTS.md D-04, D-29): later offer,
 * product or category changes never alter it. Money columns are integer cents.
 */
#[Fillable([
    'sub_order_id', 'product_id', 'product_name', 'category_slug', 'category_name', 'vendor_id', 'quantity',
    'unit_price', 'line_subtotal', 'discount_total', 'line_total',
])]
#[WithoutTimestamps]
class OrderItem extends Model
{
    /** @use HasFactory<OrderItemFactory> */
    use HasFactory;

    /** @return BelongsTo<SubOrder, $this> */
    public function subOrder(): BelongsTo
    {
        return $this->belongsTo(SubOrder::class);
    }

    /** @return BelongsTo<Product, $this> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<Vendor, $this> */
    public function vendor(): BelongsTo
    {
        return $this->belongsTo(Vendor::class);
    }

    /** @return HasMany<OrderItemDiscount, $this> */
    public function discounts(): HasMany
    {
        return $this->hasMany(OrderItemDiscount::class);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'quantity' => 'integer',
            'unit_price' => 'integer',
            'line_subtotal' => 'integer',
            'discount_total' => 'integer',
            'line_total' => 'integer',
        ];
    }
}
