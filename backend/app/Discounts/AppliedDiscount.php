<?php

declare(strict_types=1);

namespace App\Discounts;

use App\Enums\DiscountScope;
use App\Models\OrderItemDiscount;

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

    /** A discount stored on an order item, read back for the order's response. */
    public static function fromModel(OrderItemDiscount $discount): self
    {
        return new self($discount->rule_key, $discount->label, $discount->scope, $discount->amount);
    }

    /** The same discount for a different amount: a clamp, or one line's share of an order discount. */
    public function withAmount(int $amount): self
    {
        return new self($this->ruleKey, $this->label, $this->scope, $amount);
    }
}
