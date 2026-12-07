<?php

declare(strict_types=1);

namespace App\Services;

use App\Data\QuotedLine;
use App\Data\QuotedSubOrder;

/**
 * Splits the quoted lines into one sub-order per vendor (assignment Task 2, ASSESSMENTS.md D-20).
 */
final class VendorGrouper
{
    /**
     * @param  list<QuotedLine>  $lines
     * @return list<QuotedSubOrder> sorted by vendor id; lines keep their cart order within a group
     */
    public function group(array $lines): array
    {
        $byVendor = [];

        foreach ($lines as $line) {
            $byVendor[$line->line->vendorId][] = $line;
        }

        ksort($byVendor);

        $subOrders = [];

        foreach ($byVendor as $vendorId => $vendorLines) {
            $subOrders[] = QuotedSubOrder::fromLines($vendorId, $vendorLines[0]->line->vendorName, $vendorLines);
        }

        return $subOrders;
    }
}
