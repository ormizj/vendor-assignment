<?php

declare(strict_types=1);

namespace App\Data;

/**
 * A validated cart (CartRequest::toCartInput()). Lines keep the order the client sent them in.
 */
final readonly class CartInput
{
    /**
     * @param  list<CartLine>  $lines
     */
    public function __construct(
        public int $customerId,
        public array $lines,
    ) {}

    /**
     * A hash of the customer and the lines in cart order. A reused Idempotency-Key must come with the same
     * fingerprint, or it is a different cart (ASSESSMENTS.md D-38).
     */
    public function fingerprint(): string
    {
        return hash('sha256', json_encode([
            'customer_id' => $this->customerId,
            'items' => array_map(fn (CartLine $line): array => [$line->productId, $line->quantity], $this->lines),
        ], JSON_THROW_ON_ERROR));
    }
}
