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
 * A percentage off the whole order for a loyal customer. It never decides who is loyal: that is the
 * Customer::is_loyal accessor alone (D-07).
 */
final class LoyaltyCustomerDiscountRule implements DiscountRuleInterface
{
    public function __construct(
        #[Config('discounts.loyalty.basis_points')] private readonly int $basisPoints,
    ) {}

    public function key(): string
    {
        return 'loyalty';
    }

    public function scope(): DiscountScope
    {
        return DiscountScope::Order;
    }

    public function apply(DiscountContext $context): ?AppliedDiscount
    {
        if (! $context->customer->is_loyal) {
            return null;
        }

        return new AppliedDiscount(
            ruleKey: $this->key(),
            label: 'Loyal customer −'.BasisPoints::toPercent($this->basisPoints),
            scope: $this->scope(),
            amount: Money::percentOf($context->base, $this->basisPoints),
        );
    }
}
