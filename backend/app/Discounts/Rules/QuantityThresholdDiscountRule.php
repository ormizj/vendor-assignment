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
 * A percentage off a line once its quantity reaches a tier; the highest tier met applies.
 */
final class QuantityThresholdDiscountRule implements DiscountRuleInterface
{
    /**
     * @param  array<int, int>  $tiers  minimum quantity => basis points
     */
    public function __construct(
        #[Config('discounts.quantity.tiers')] private readonly array $tiers,
    ) {}

    public function key(): string
    {
        return 'quantity';
    }

    public function scope(): DiscountScope
    {
        return DiscountScope::Line;
    }

    public function apply(DiscountContext $context): ?AppliedDiscount
    {
        if ($context->line === null) {
            return null;
        }

        $minimum = null;

        foreach (array_keys($this->tiers) as $tierMinimum) {
            if ($context->line->quantity >= $tierMinimum && ($minimum === null || $tierMinimum > $minimum)) {
                $minimum = $tierMinimum;
            }
        }

        if ($minimum === null) {
            return null;
        }

        $basisPoints = $this->tiers[$minimum];

        return new AppliedDiscount(
            ruleKey: $this->key(),
            label: "{$minimum}+ units −".BasisPoints::toPercent($basisPoints),
            scope: $this->scope(),
            amount: Money::percentOf($context->base, $basisPoints),
        );
    }
}
