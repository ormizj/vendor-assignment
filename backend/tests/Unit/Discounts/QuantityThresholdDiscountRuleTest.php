<?php

declare(strict_types=1);

use App\Data\PricedLine;
use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountContext;
use App\Discounts\Rules\QuantityThresholdDiscountRule;
use App\Enums\DiscountScope;
use App\Models\Customer;

/** A line-scope context for `$quantity` units at `$unitPrice` cents, based on the line subtotal. */
function quantityRuleContext(int $quantity, int $unitPrice = 1000): DiscountContext
{
    $line = new PricedLine(1, 'USB-C cable', 'electronics', 'Electronics', 1, 'Vendor A', $quantity, $unitPrice);

    return new DiscountContext(new Customer, $line->subtotal, $line);
}

describe('QuantityThresholdDiscountRule', function () {
    it('identifies itself as the line-scope quantity rule', function () {
        $rule = new QuantityThresholdDiscountRule([10 => 500]);

        expect($rule->key())->toBe('quantity')
            ->and($rule->scope())->toBe(DiscountScope::Line);
    });

    it('applies from the threshold quantity upwards and not below it', function (int $quantity, ?int $expectedAmount) {
        $rule = new QuantityThresholdDiscountRule([10 => 500]);

        $discount = $rule->apply(quantityRuleContext($quantity));

        if ($expectedAmount === null) {
            expect($discount)->toBeNull();

            return;
        }

        expect($discount)->toEqual(new AppliedDiscount('quantity', '10+ units −5%', DiscountScope::Line, $expectedAmount));
    })->with([
        '9 units: below the threshold' => [9, null],
        '10 units: at the threshold, 5% of 10000' => [10, 500],
        '11 units: above the threshold, 5% of 11000' => [11, 550],
    ]);

    it('applies only the highest tier the quantity meets', function (int $quantity, ?int $expectedAmount, ?string $expectedLabel) {
        $rule = new QuantityThresholdDiscountRule([10 => 500, 50 => 1000]);

        $discount = $rule->apply(quantityRuleContext($quantity));

        if ($expectedAmount === null) {
            expect($discount)->toBeNull();

            return;
        }

        expect($discount)->toEqual(new AppliedDiscount('quantity', (string) $expectedLabel, DiscountScope::Line, $expectedAmount));
    })->with([
        '9 units: no tier' => [9, null, null],
        '10 units: first tier, 5% of 10000' => [10, 500, '10+ units −5%'],
        '49 units: still the first tier, 5% of 49000' => [49, 2450, '10+ units −5%'],
        '50 units: second tier, 10% of 50000' => [50, 5000, '50+ units −10%'],
        '51 units: second tier, 10% of 51000' => [51, 5100, '50+ units −10%'],
    ]);

    it('picks the highest tier met regardless of the order the tiers are configured in', function () {
        $rule = new QuantityThresholdDiscountRule([50 => 1000, 10 => 500]);

        expect($rule->apply(quantityRuleContext(60)))
            ->toEqual(new AppliedDiscount('quantity', '50+ units −10%', DiscountScope::Line, 6000))
            ->and($rule->apply(quantityRuleContext(20)))
            ->toEqual(new AppliedDiscount('quantity', '10+ units −5%', DiscountScope::Line, 1000));
    });

    it('rounds the amount half up through Money', function () {
        $rule = new QuantityThresholdDiscountRule([10 => 500]);

        // 10 × 199 = 1990; 5% = 99.5, which rounds half up to 100.
        expect($rule->apply(quantityRuleContext(10, 199))?->amount)->toBe(100);
    });

    it('shows a fractional percentage in the label', function () {
        $rule = new QuantityThresholdDiscountRule([10 => 750]);

        // 7.5% of 10000 = 750.
        expect($rule->apply(quantityRuleContext(10)))
            ->toEqual(new AppliedDiscount('quantity', '10+ units −7.5%', DiscountScope::Line, 750));
    });

    it('does not apply when no tiers are configured', function () {
        $rule = new QuantityThresholdDiscountRule([]);

        expect($rule->apply(quantityRuleContext(1000)))->toBeNull();
    });
});
