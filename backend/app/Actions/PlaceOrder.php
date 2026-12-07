<?php

declare(strict_types=1);

namespace App\Actions;

use App\Data\CartInput;
use App\Data\IdempotencyKey;
use App\Data\PlacedOrder;
use App\Models\Order;
use App\Services\OrderPlacer;
use Illuminate\Validation\ValidationException;

/**
 * Places an order: quote the cart against live offers (never trusting client prices, D-17), persist it,
 * then read it back with everything OrderResource renders. A repeated Idempotency-Key returns the order the
 * key already placed, and a key reused for a different cart is rejected (D-38).
 */
final readonly class PlaceOrder
{
    public const string KEY_REUSED_MESSAGE = 'This Idempotency-Key was already used with a different cart.';

    public function __construct(
        private QuoteCart $quoteCart,
        private OrderPlacer $orderPlacer,
    ) {}

    /**
     * @throws ValidationException when the key was already used with a different cart
     */
    public function handle(CartInput $cart, ?string $idempotencyKey = null): PlacedOrder
    {
        $key = $idempotencyKey === null ? null : new IdempotencyKey($idempotencyKey, $cart->fingerprint());

        $order = $this->orderPlacer->place($this->quoteCart->handle($cart), $key);
        $replayed = ! $order->wasRecentlyCreated;

        // A key names one cart. Reusing it for another is a client error, never a silent replay.
        if ($replayed && $order->idempotency_fingerprint !== $key?->fingerprint) {
            throw ValidationException::withMessages(['idempotency_key' => self::KEY_REUSED_MESSAGE]);
        }

        // Read back what was committed, so the response shows the stored snapshots.
        return new PlacedOrder(Order::query()->withDetails()->findOrFail($order->id), $replayed);
    }
}
