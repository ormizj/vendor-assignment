<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\VendorOfferFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\WithoutTimestamps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One vendor's price for one product, in integer cents.
 */
#[Fillable(['product_id', 'vendor_id', 'price'])]
#[WithoutTimestamps]
class VendorOffer extends Model
{
    /** @use HasFactory<VendorOfferFactory> */
    use HasFactory;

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

    /**
     * Cheapest offer first; a price tie goes to the lowest vendor id (ASSESSMENTS.md D-03).
     *
     * @param  Builder<self>  $query
     */
    public function scopeCheapestFirst(Builder $query): void
    {
        $query->orderBy('price')->orderBy('vendor_id');
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'price' => 'integer',
        ];
    }
}
