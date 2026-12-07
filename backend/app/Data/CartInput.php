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
}
