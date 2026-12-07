<?php

declare(strict_types=1);

namespace App\Discounts\Rules;

use App\Discounts\AppliedDiscount;
use App\Discounts\BasisPoints;
use App\Discounts\DiscountContext;
use App\Discounts\DiscountRuleInterface;
use App\Enums\DiscountScope;
use App\Support\Money;
use Illuminate\Container\Attributes\Config;

/**
 * A percentage off a line whose product is in a discounted category (keyed by slug, D-19).
 */
final class CategoryDiscountRule implements DiscountRuleInterface
{
    /**
     * @param  array<string, int>  $rates  category slug => basis points
     */
    public function __construct(
        #[Config('discounts.category')] private readonly array $rates,
    ) {}

    public function key(): string
    {
        return 'category';
    }

    public function scope(): DiscountScope
    {
        return DiscountScope::Line;
    }

    public function apply(DiscountContext $context): ?AppliedDiscount
    {
        $line = $context->line;

        if ($line === null || ! array_key_exists($line->categorySlug, $this->rates)) {
            return null;
        }

        $basisPoints = $this->rates[$line->categorySlug];

        return new AppliedDiscount(
            ruleKey: $this->key(),
            label: "{$line->categoryName} −".BasisPoints::toPercent($basisPoints),
            scope: $this->scope(),
            amount: Money::percentOf($context->base, $basisPoints),
        );
    }
}
