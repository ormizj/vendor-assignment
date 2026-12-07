<?php

declare(strict_types=1);

namespace App\Discounts;

use App\Enums\DiscountScope;

/**
 * A discount rule (ASSESSMENTS.md D-05, D-16). Rules are pure: no writes, no side effects, no hidden
 * clock. They never know about each other; DiscountEngine alone decides how they combine (D-06).
 *
 * To add a rule: implement this interface and list the class in config('discounts.rules').
 */
interface DiscountRuleInterface
{
    /** A stable identifier, stored on each applied discount: 'quantity', 'category', 'loyalty'. */
    public function key(): string;

    /** Line rules compete per line; order rules compete on the order after line discounts. */
    public function scope(): DiscountScope;

    /** The discount this rule gives in $context, or null when it doesn't apply. */
    public function apply(DiscountContext $context): ?AppliedDiscount;
}
