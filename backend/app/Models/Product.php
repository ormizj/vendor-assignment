<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\ProductFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\WithoutTimestamps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable(['category_id', 'name'])]
#[WithoutTimestamps]
class Product extends Model
{
    /** @use HasFactory<ProductFactory> */
    use HasFactory;

    /** @return BelongsTo<Category, $this> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /** @return HasMany<VendorOffer, $this> */
    public function offers(): HasMany
    {
        return $this->hasMany(VendorOffer::class);
    }

    /**
     * The offer an order would use: the same cheapestFirst scope as PriceResolver, so the catalogue price
     * is the order price. A has-one keeps the first row per product, which is the cheapest, a tie going to
     * the offer that reached that price first (D-35).
     *
     * @return HasOne<VendorOffer, $this>
     */
    public function bestOffer(): HasOne
    {
        return $this->hasOne(VendorOffer::class)->cheapestFirst();
    }

    /**
     * Everything ProductResource reads, eager-loaded, in id order.
     *
     * @param  Builder<self>  $query
     */
    public function scopeForCatalogue(Builder $query): void
    {
        $query->with(['category', 'bestOffer.vendor'])->orderBy('id');
    }
}
