<?php

declare(strict_types=1);

namespace App\Observers;

use App\Models\VendorOffer;

/**
 * Keeps price_changed_at honest for price-time priority (ASSESSMENTS.md D-35): a new price restarts the
 * offer's clock, so a vendor that raises its price and drops it back loses its place in a tie. Saving the
 * same price or another attribute keeps the place, and an explicitly given time (seeders, tests) is kept.
 * Mass writes (query update, upsert, insert) bypass model events: they must set price_changed_at themselves.
 */
final class VendorOfferObserver
{
    public function saving(VendorOffer $offer): void
    {
        if ($offer->isDirty('price') && ! $offer->isDirty('price_changed_at')) {
            $offer->price_changed_at = now()->toImmutable();
        }
    }
}
