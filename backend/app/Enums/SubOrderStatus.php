<?php

declare(strict_types=1);

namespace App\Enums;

enum SubOrderStatus: string
{
    case Pending = 'pending';
    case Notified = 'notified';
}
