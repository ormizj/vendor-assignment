<?php

declare(strict_types=1);

/*
| Discount configuration. Every tunable number lives here, never in a class.
| Percentages are basis points (1000 = 10%). Reasoning: ASSESSMENTS.md D-05, D-06, D-07.
*/

return [
    'loyalty' => [
        // A customer is loyal with at least this many prior orders (Customer::is_loyal, D-07, D-18).
        'min_orders' => 3,
    ],
];
