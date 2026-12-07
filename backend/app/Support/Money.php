<?php

declare(strict_types=1);

namespace App\Support;

use InvalidArgumentException;

/**
 * The only place money is rounded (ASSESSMENTS.md D-02). Amounts are integer cents and percentages are
 * integer basis points (1000 = 10%), so no float ever touches a price.
 */
final class Money
{
    /** Every amount is in this currency's minor unit (cents); multi-currency is out of scope (D-02). */
    public const string CURRENCY = 'USD';

    private const int BASIS_POINTS_PER_WHOLE = 10_000;

    /** Added before the integer division so that exactly half a cent rounds up. */
    private const int HALF_UP_OFFSET = 5_000;

    /**
     * $basisPoints of $cents, rounded to the nearest cent with an exact half rounding up:
     * percentOf(30, 500) = 2 (1.5 rounds up), percentOf(9, 500) = 0 (0.45 rounds down). This is PHP's
     * round() default and Magento's discount rounding; there is no minimum discount (D-24).
     */
    public static function percentOf(int $cents, int $basisPoints): int
    {
        if ($cents < 0 || $basisPoints < 0) {
            throw new InvalidArgumentException('Money::percentOf takes non-negative cents and basis points.');
        }

        return intdiv($cents * $basisPoints + self::HALF_UP_OFFSET, self::BASIS_POINTS_PER_WHOLE);
    }

    /**
     * Split $amount into whole cents in proportion to $weights, by the largest-remainder method: floor
     * each share, then hand the leftover cents one at a time to the largest remainders, ties going to the
     * earlier position. The shares always sum to $amount (or are all 0 when every weight is 0).
     *
     * allocate(10, [1, 1, 1]) = [4, 3, 3]
     *
     * @param  list<int>  $weights
     * @return list<int>
     */
    public static function allocate(int $amount, array $weights): array
    {
        if ($amount < 0) {
            throw new InvalidArgumentException('Money::allocate takes a non-negative amount.');
        }

        foreach ($weights as $weight) {
            if ($weight < 0) {
                throw new InvalidArgumentException('Money::allocate takes non-negative weights.');
            }
        }

        $totalWeight = array_sum($weights);

        if ($totalWeight === 0) {
            return array_fill(0, count($weights), 0);
        }

        $shares = [];
        $remainders = [];

        foreach ($weights as $index => $weight) {
            $shares[$index] = intdiv($amount * $weight, $totalWeight);
            $remainders[$index] = ($amount * $weight) % $totalWeight;
        }

        // Positions by remainder, largest first; usort is stable, so equal remainders keep their order.
        $positions = array_keys($weights);
        usort($positions, fn (int $a, int $b): int => $remainders[$b] <=> $remainders[$a]);

        $leftover = $amount - array_sum($shares);

        for ($i = 0; $i < $leftover; $i++) {
            $shares[$positions[$i]]++;
        }

        return $shares;
    }
}
