<?php

declare(strict_types=1);

namespace App\Discounts;

/**
 * Formats basis points for discount labels: 1000 → "10%", 750 → "7.5%". Display text only; it never
 * takes part in money arithmetic.
 */
final class BasisPoints
{
    private const int PER_PERCENT = 100;

    public static function toPercent(int $basisPoints): string
    {
        $whole = intdiv($basisPoints, self::PER_PERCENT);
        // Two digits, because a percent has 100 basis points; trailing zeros are dropped (50 → "5").
        $fraction = rtrim(sprintf('%02d', $basisPoints % self::PER_PERCENT), '0');

        return $fraction === '' ? "{$whole}%" : "{$whole}.{$fraction}%";
    }
}
