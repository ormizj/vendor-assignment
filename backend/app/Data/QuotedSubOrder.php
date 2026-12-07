<?php

declare(strict_types=1);

namespace App\Data;

/**
 * The lines one vendor fulfils, with their totals. Every total is the sum of its lines, so a sub-order
 * can never disagree with its items. Money is integer cents.
 */
final readonly class QuotedSubOrder
{
    /**
     * @param  list<QuotedLine>  $lines
     */
    private function __construct(
        public int $vendorId,
        public string $vendorName,
        public array $lines,
        public int $subtotal,
        public int $discountTotal,
        public int $total,
    ) {}

    /**
     * @param  list<QuotedLine>  $lines
     */
    public static function fromLines(int $vendorId, string $vendorName, array $lines): self
    {
        return new self(
            vendorId: $vendorId,
            vendorName: $vendorName,
            lines: $lines,
            subtotal: array_sum(array_map(fn (QuotedLine $line): int => $line->line->subtotal, $lines)),
            discountTotal: array_sum(array_map(fn (QuotedLine $line): int => $line->discountTotal, $lines)),
            total: array_sum(array_map(fn (QuotedLine $line): int => $line->total, $lines)),
        );
    }
}
