<?php

declare(strict_types=1);

namespace App\Data;

/**
 * One cart line priced at its cheapest offer (PriceResolver). Money is integer cents.
 */
final readonly class PricedLine
{
    /** unitPrice × quantity, in cents. */
    public int $subtotal;

    public function __construct(
        public int $productId,
        public string $productName,
        public string $categorySlug,
        public string $categoryName,
        public int $vendorId,
        public string $vendorName,
        public int $quantity,
        public int $unitPrice,
    ) {
        $this->subtotal = $unitPrice * $quantity;
    }
}
