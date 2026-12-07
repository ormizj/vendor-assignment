<?php

declare(strict_types=1);

namespace App\Http\Requests;

/**
 * POST /api/orders: the same cart as a quote, plus an optional Idempotency-Key header that makes a retry
 * safe (ASSESSMENTS.md D-38). The header is validated with the body, under `idempotency_key`.
 */
class PlaceOrderRequest extends CartRequest
{
    public const string IDEMPOTENCY_HEADER = 'Idempotency-Key';

    /** Stripe's limit for an idempotency key. */
    public const int MAX_IDEMPOTENCY_KEY_LENGTH = 255;

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            ...parent::rules(),
            'idempotency_key' => ['nullable', 'string', 'max:'.self::MAX_IDEMPOTENCY_KEY_LENGTH],
        ];
    }

    /**
     * The body, plus the header under `idempotency_key`. The header always wins, so a key in the body is
     * never read.
     *
     * @return array<string, mixed>
     */
    public function validationData(): array
    {
        return [...parent::validationData(), 'idempotency_key' => $this->idempotencyKey()];
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return ['idempotency_key' => self::IDEMPOTENCY_HEADER.' header'];
    }

    /** The header's value. A missing or blank header means the request has no key. */
    public function idempotencyKey(): ?string
    {
        $key = $this->header(self::IDEMPOTENCY_HEADER);

        return is_string($key) && $key !== '' ? $key : null;
    }
}
