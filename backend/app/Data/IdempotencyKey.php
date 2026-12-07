<?php

declare(strict_types=1);

namespace App\Data;

/**
 * An Idempotency-Key header and the fingerprint of the cart it came with (ASSESSMENTS.md D-38).
 */
final readonly class IdempotencyKey
{
    public function __construct(
        public string $key,
        /** CartInput::fingerprint() of the request that sent the key. */
        public string $fingerprint,
    ) {}
}
