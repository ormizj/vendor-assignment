<?php

declare(strict_types=1);

namespace App\Models;

use App\Observers\VendorOfferObserver;
use Carbon\CarbonImmutable;
use Database\Factories\VendorOfferFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\ObservedBy;
use Illuminate\Database\Eloquent\Attributes\WithoutTimestamps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One vendor's price for one product, in integer cents, and when the vendor last changed it.
 *
 * @property CarbonImmutable $price_changed_at cast from the timestamp column; decides a price tie (D-35)
 */
#[Fillable(['product_id', 'vendor_id', 'price', 'price_changed_at'])]
#[ObservedBy(VendorOfferObserver::class)]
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
     * Cheapest offer first. A price tie goes to the offer that reached that price first, and only identical
     * times fall back to the lowest vendor id: price-time priority (ASSESSMENTS.md D-35).
     *
     * @param  Builder<self>  $query
     */
    public function scopeCheapestFirst(Builder $query): void
    {
        $query->orderBy('price')->orderBy('price_changed_at')->orderBy('vendor_id');
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'price' => 'integer',
            'price_changed_at' => 'immutable_datetime',
        ];
    }
}
