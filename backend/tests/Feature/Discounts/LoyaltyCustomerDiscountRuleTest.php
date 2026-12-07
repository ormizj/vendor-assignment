<?php

declare(strict_types=1);

use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountContext;
use App\Discounts\Rules\LoyaltyCustomerDiscountRule;
use App\Enums\DiscountScope;
use App\Models\Customer;
use App\Models\Order;

/*
| A Feature test because the rule reads the is_loyal accessor, which needs config and the database.
*/

function loyaltyRuleCustomer(int $orders): Customer
{
    $customer = Customer::factory()->create();

    if ($orders > 0) {
        Order::factory()->count($orders)->for($customer)->create();
    }

    return Customer::withCount('orders')->findOrFail($customer->id);
}

/** An order-scope context: the base is the post-stage-1 subtotal and there is no line. */
function loyaltyRuleContext(Customer $customer, int $base = 30300): DiscountContext
{
    return new DiscountContext($customer, $base, null);
}

describe('LoyaltyCustomerDiscountRule', function () {
    it('identifies itself as the order-scope loyalty rule', function () {
        $rule = new LoyaltyCustomerDiscountRule(500);

        expect($rule->key())->toBe('loyalty')
            ->and($rule->scope())->toBe(DiscountScope::Order);
    });

    it('gives a loyal customer 5% of the order base: 1515 on the reference cart\'s 30300', function () {
        $rule = new LoyaltyCustomerDiscountRule(500);

        expect($rule->apply(loyaltyRuleContext(loyaltyRuleCustomer(3))))
            ->toEqual(new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 1515));
    });

    it('applies only to a loyal customer', function (int $orders, ?int $expectedAmount) {
        $rule = new LoyaltyCustomerDiscountRule(500);

        expect($rule->apply(loyaltyRuleContext(loyaltyRuleCustomer($orders)))?->amount)->toBe($expectedAmount);
    })->with([
        'no orders: not loyal' => [0, null],
        '2 orders: not loyal' => [2, null],
        '3 orders: loyal' => [3, 1515],
    ]);

    it('rounds half up and shows a fractional percentage in the label', function () {
        $rule = new LoyaltyCustomerDiscountRule(750);

        // 7.5% of 30300 = 2272.5, which rounds half up to 2273.
        expect($rule->apply(loyaltyRuleContext(loyaltyRuleCustomer(3))))
            ->toEqual(new AppliedDiscount('loyalty', 'Loyal customer −7.5%', DiscountScope::Order, 2273));
    });

    it('takes its rate from discounts.loyalty.basis_points when resolved from the container', function () {
        config(['discounts.loyalty.basis_points' => 1000]);

        $rule = app(LoyaltyCustomerDiscountRule::class);

        expect($rule->apply(loyaltyRuleContext(loyaltyRuleCustomer(3))))
            ->toEqual(new AppliedDiscount('loyalty', 'Loyal customer −10%', DiscountScope::Order, 3030));
    });
});
