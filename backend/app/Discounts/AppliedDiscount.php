<?php

declare(strict_types=1);

namespace App\Discounts;

use App\Enums\DiscountScope;

/**
 * A discount a rule gave, with the label that explains it ("Electronics −10%"). Amount is in cents.
 */
final readonly class AppliedDiscount
{
    public function __construct(
        public string $ruleKey,
        public string $label,
        public DiscountScope $scope,
        public int $amount,
    ) {}

    /** The same discount for a different amount: a clamp, or one line's share of an order discount. */
    public function withAmount(int $amount): self
    {
        return new self($this->ruleKey, $this->label, $this->scope, $amount);
    }
}
