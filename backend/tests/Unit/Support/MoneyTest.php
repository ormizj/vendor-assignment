<?php

declare(strict_types=1);

use App\Support\Money;

describe('percentOf', function () {
    it('takes a basis-point percentage of an amount in cents, rounding half up', function (int $cents, int $basisPoints, int $expected) {
        expect(Money::percentOf($cents, $basisPoints))->toBe($expected);
    })->with([
        'exact: 10% of 12000' => [12000, 1000, 1200],
        'exact: 5% of 12000' => [12000, 500, 600],
        'exact: 5% of 30300 (reference-cart loyalty)' => [30300, 500, 1515],
        'exact half rounds up: 5% of 30 = 1.5' => [30, 500, 2],
        'exact half rounds up: 5% of 10 = 0.5' => [10, 500, 1],
        'exact half rounds up: 50% of 1 = 0.5' => [1, 5000, 1],
        'below half rounds down: 5% of 9 = 0.45' => [9, 500, 0],
        'above half rounds up: 5% of 11 = 0.55' => [11, 500, 1],
        'fractional rate: 7.5% of 1999 = 149.925' => [1999, 750, 150],
        'zero amount' => [0, 1000, 0],
        'zero rate' => [12000, 0, 0],
        'full rate: 100% of 1234' => [1234, 10000, 1234],
    ]);
});

describe('allocate', function () {
    it('gives a rounding leftover to the earliest line when remainders tie', function () {
        expect(Money::allocate(10, [1, 1, 1]))->toBe([4, 3, 3]);
    });

    it('gives leftover cents one at a time, in position order, across tied remainders', function () {
        expect(Money::allocate(2, [1, 1, 1]))->toBe([1, 1, 0]);
        expect(Money::allocate(100, [1, 1, 1]))->toBe([34, 33, 33]);
    });

    it('gives a leftover cent to the largest remainder, not to the first position', function () {
        // 10 × 1/3 = 3.33, 10 × 2/3 = 6.67: floors [3, 6], the 0.67 remainder wins the leftover cent.
        expect(Money::allocate(10, [1, 2]))->toBe([3, 7]);
    });

    it('splits the reference-cart loyalty discount pro-rata with no leftover', function () {
        expect(Money::allocate(1515, [10800, 18000, 1500]))->toBe([540, 900, 75]);
    });

    it('returns all zeros when every weight is zero', function () {
        expect(Money::allocate(100, [0, 0, 0]))->toBe([0, 0, 0]);
    });

    it('returns all zeros when the amount is zero', function () {
        expect(Money::allocate(0, [5, 10, 15]))->toBe([0, 0, 0]);
    });

    it('never gives a share to a zero-weight line', function () {
        expect(Money::allocate(3, [0, 3, 0]))->toBe([0, 3, 0]);
    });

    it('returns one share per weight, in the same order', function () {
        expect(Money::allocate(7, [5]))->toBe([7]);
        expect(Money::allocate(600, [300, 200, 100]))->toBe([300, 200, 100]);
    });

    it('always sums exactly to the amount when any weight is positive', /** @param list<int> $weights */ function (int $amount, array $weights) {
        $shares = Money::allocate($amount, $weights);

        expect($shares)->toHaveCount(count($weights))
            ->and(array_sum($shares))->toBe($amount);
    })->with([
        'three equal lines, leftover 1' => [10, [1, 1, 1]],
        'three equal lines, leftover 2' => [11, [1, 1, 1]],
        'reference cart' => [1515, [10800, 18000, 1500]],
        'uneven weights' => [1001, [333, 333, 334]],
        'primes' => [97, [7, 11, 13, 17]],
        'one cent over many lines' => [1, [5, 5, 5, 5, 5]],
        'with a zero weight' => [50, [0, 7, 3]],
        'large amounts' => [987654321, [123456789, 987654321, 1]],
    ]);

    it('never gives a line more than its weight when the amount is at most the total weight', /** @param list<int> $weights */ function (int $amount, array $weights) {
        $shares = Money::allocate($amount, $weights);

        foreach ($shares as $index => $share) {
            expect($share)->toBeGreaterThanOrEqual(0)
                ->and($share)->toBeLessThanOrEqual($weights[$index]);
        }
    })->with([
        'amount equals total weight' => [30300, [10800, 18000, 1500]],
        'one cent less than total weight' => [2, [1, 1, 1]],
        'tiny weights' => [3, [1, 1, 1, 0]],
        'tiny weight beside a large one' => [1000, [1, 999]],
        'odd split' => [5, [1, 2, 3]],
    ]);

    it('stays exact at the largest order subtotal (D-28)', function () {
        $max = 99_999_999;
        $discount = Money::percentOf($max, 10_000);

        expect($discount)->toBe($max)
            ->and(Money::allocate($discount, [$max - 1, 1]))->toBe([$max - 1, 1])
            ->and(Money::allocate(Money::percentOf($max, 500), [33_333_333, 33_333_333, 33_333_333]))
            ->toBe([1_666_667, 1_666_667, 1_666_666]);
    });
});
