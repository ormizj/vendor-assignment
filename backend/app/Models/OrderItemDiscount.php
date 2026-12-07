<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\DiscountScope;
use Database\Factories\OrderItemDiscountFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\WithoutTimestamps;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One discount applied to one order item, kept so the order can show what was applied and why.
 *
 * @property DiscountScope $scope cast from the string column
 */
#[Fillable(['order_item_id', 'rule_key', 'label', 'scope', 'amount'])]
#[WithoutTimestamps]
class OrderItemDiscount extends Model
{
    /** @use HasFactory<OrderItemDiscountFactory> */
    use HasFactory;

    /** @return BelongsTo<OrderItem, $this> */
    public function orderItem(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'scope' => DiscountScope::class,
            'amount' => 'integer',
        ];
    }
}
