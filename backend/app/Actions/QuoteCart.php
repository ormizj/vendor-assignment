<?php

declare(strict_types=1);

namespace App\Actions;

use App\Data\CartInput;
use App\Data\PricedLine;
use App\Data\Quote;
use App\Discounts\DiscountEngine;
use App\Models\Customer;
use App\Services\PriceResolver;
use App\Services\VendorGrouper;
use Illuminate\Validation\ValidationException;

/**
 * Prices, discounts and groups a cart without persisting anything: price → discount → group.
 * POST /api/cart/quote returns this, and PlaceOrder hands the same Quote to OrderPlacer to persist,
 * so the quote and the placed order can never disagree.
 */
final readonly class QuoteCart
{
    /**
     * The largest order subtotal, in cents: $999,999.99, Stripe's maximum charge in USD (D-28). It keeps
     * every product inside the discount maths (at most 10^8 × 10^8) far below PHP_INT_MAX.
     */
    public const int MAX_SUBTOTAL = 99_999_999;

    public const string MAX_SUBTOTAL_MESSAGE = 'The order subtotal must not exceed $999,999.99.';

    public function __construct(
        private PriceResolver $prices,
        private DiscountEngine $discounts,
        private VendorGrouper $grouper,
    ) {}

    /**
     * @throws ValidationException when the cart's subtotal is over MAX_SUBTOTAL
     */
    public function handle(CartInput $cart): Quote
    {
        // Loaded before any order is written, so loyalty counts prior orders only (D-18).
        $customer = Customer::query()->withCount('orders')->findOrFail($cart->customerId);

        $priced = $this->prices->resolve($cart);

        $subtotal = array_sum(array_map(fn (PricedLine $line): int => $line->subtotal, $priced));

        if ($subtotal > self::MAX_SUBTOTAL) {
            throw ValidationException::withMessages(['items' => self::MAX_SUBTOTAL_MESSAGE]);
        }

        $lines = $this->discounts->apply($priced, $customer);

        return Quote::fromSubOrders($customer, $this->grouper->group($lines));
    }
}
