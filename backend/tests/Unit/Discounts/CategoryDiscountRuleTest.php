<?php

declare(strict_types=1);

use App\Data\PricedLine;
use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountContext;
use App\Discounts\Rules\CategoryDiscountRule;
use App\Enums\DiscountScope;
use App\Models\Customer;

/** A line-scope context for a line in the given category, based on the line subtotal. */
function categoryRuleContext(string $slug, string $name, int $quantity = 12, int $unitPrice = 1000): DiscountContext
{
    $line = new PricedLine(1, 'Some product', $slug, $name, 1, 'Vendor A', $quantity, $unitPrice);

    return new DiscountContext(new Customer, $line->subtotal, $line);
}

describe('CategoryDiscountRule', function () {
    it('identifies itself as the line-scope category rule', function () {
        $rule = new CategoryDiscountRule(['electronics' => 1000]);

        expect($rule->key())->toBe('category')
            ->and($rule->scope())->toBe(DiscountScope::Line);
    });

    it('applies the mapped rate to a line in a mapped category, labelled with the category name', function () {
        $rule = new CategoryDiscountRule(['electronics' => 1000]);

        // 12 × 1000 = 12000; 10% = 1200 (reference-cart USB-C line).
        expect($rule->apply(categoryRuleContext('electronics', 'Electronics')))
            ->toEqual(new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 1200));
    });

    it('does not apply to a line whose category is not mapped', function () {
        $rule = new CategoryDiscountRule(['electronics' => 1000]);

        expect($rule->apply(categoryRuleContext('stationery', 'Stationery', 3, 500)))->toBeNull();
    });

    it('applies whatever the quantity, even to a single unit', function () {
        $rule = new CategoryDiscountRule(['electronics' => 1000]);

        // 1 × 10000; 10% = 1000.
        expect($rule->apply(categoryRuleContext('electronics', 'Electronics', 1, 10000))?->amount)->toBe(1000);
    });

    it('uses the rate of the line\'s own category when several are mapped', function () {
        $rule = new CategoryDiscountRule(['electronics' => 1000, 'books' => 750]);

        // 2 × 1999 = 3998; 7.5% = 299.85, which rounds half up to 300.
        expect($rule->apply(categoryRuleContext('books', 'Books', 2, 1999)))
            ->toEqual(new AppliedDiscount('category', 'Books −7.5%', DiscountScope::Line, 300));
    });

    it('matches on the category slug, not the display name', function () {
        $rule = new CategoryDiscountRule(['electronics' => 1000]);

        expect($rule->apply(categoryRuleContext('gadgets', 'electronics')))->toBeNull();
    });

    it('rounds the amount half up through Money', function () {
        $rule = new CategoryDiscountRule(['electronics' => 500]);

        // 1 × 30 = 30; 5% = 1.5, which rounds half up to 2.
        expect($rule->apply(categoryRuleContext('electronics', 'Electronics', 1, 30))?->amount)->toBe(2);
    });
});
