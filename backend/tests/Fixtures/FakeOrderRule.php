<?php

declare(strict_types=1);

namespace Tests\Fixtures;

use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountContext;
use App\Discounts\DiscountRuleInterface;
use App\Enums\DiscountScope;

/**
 * A test-only order rule for the registration proof (docs/BACKEND-ARCHITECTURE.md §6.3). It always
 * gives a flat 100 cents, so its effect on a quote is unmistakable. No production class knows about it.
 */
final class FakeOrderRule implements DiscountRuleInterface
{
    public const AMOUNT = 100;

    public const LABEL = 'Fake −$1';

    public function key(): string
    {
        return 'fake';
    }

    public function scope(): DiscountScope
    {
        return DiscountScope::Order;
    }

    public function apply(DiscountContext $context): AppliedDiscount
    {
        return new AppliedDiscount($this->key(), self::LABEL, $this->scope(), self::AMOUNT);
    }
}
