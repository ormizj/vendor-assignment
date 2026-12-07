<?php

declare(strict_types=1);

use App\Discounts\Rules\CategoryDiscountRule;
use App\Discounts\Rules\LoyaltyCustomerDiscountRule;
use App\Discounts\Rules\QuantityThresholdDiscountRule;

/*
| Discount configuration. Every tunable number lives here, never in a class.
| Percentages are basis points (1000 = 10%). Reasoning: ASSESSMENTS.md D-05, D-06, D-07, D-19.
*/

return [
    /*
    | The active rules, tagged 'discount.rules' by DiscountServiceProvider. To add a rule, write a class
    | implementing DiscountRuleInterface and list it here. The order is the tie-break priority when two
    | rules in the same stage give the same amount.
    */
    'rules' => [
        QuantityThresholdDiscountRule::class,
        CategoryDiscountRule::class,
        LoyaltyCustomerDiscountRule::class,
    ],

    // Minimum line quantity => basis points. The highest tier met applies.
    'quantity' => [
        'tiers' => [10 => 500],
    ],

    // Category slug => basis points.
    'category' => [
        'electronics' => 1000,
    ],

    'loyalty' => [
        // A customer is loyal with at least this many prior orders (Customer::is_loyal, D-07, D-18).
        'min_orders' => 3,
        'basis_points' => 500,
    ],
];
