<?php

declare(strict_types=1);

namespace App\Rules;

use App\Models\VendorOffer;
use App\Services\PriceResolver;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * The product has at least one vendor offer, so it can be priced. A rule of its own rather than a second
 * `exists` rule, because Laravel keys custom messages by rule name: two `exists` rules on one field would
 * share a message, and an unknown product would wrongly read "has no available offer" (D-26).
 */
final class HasAvailableOffer implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! VendorOffer::query()->where('product_id', $value)->exists()) {
            $fail(PriceResolver::NO_OFFER_MESSAGE);
        }
    }
}
