<?php

declare(strict_types=1);

namespace App\Enums;

enum DiscountScope: string
{
    /** Applies to one cart line; line rules compete per line. */
    case Line = 'line';

    /** Applies to the whole order after line rules; allocated pro-rata to the lines. */
    case Order = 'order';
}
