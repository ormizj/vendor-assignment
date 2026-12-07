<?php

declare(strict_types=1);

namespace App\Actions;

use App\Data\CartInput;
use App\Data\Quote;
use App\Discounts\DiscountEngine;
use App\Models\Customer;
use App\Services\PriceResolver;
use App\Services\VendorGrouper;

/**
 * Prices, discounts and groups a cart without persisting anything: price → discount → group.
 * POST /api/cart/quote returns this, and PlaceOrder hands the same Quote to OrderPlacer to persist,
 * so the quote and the placed order can never disagree.
 */
final readonly class QuoteCart
{
    public function __construct(
        private PriceResolver $prices,
        private DiscountEngine $discounts,
        private VendorGrouper $grouper,
    ) {}

    public function handle(CartInput $cart): Quote
    {
        // Loaded before any order is written, so loyalty counts prior orders only (D-18).
        $customer = Customer::query()->withCount('orders')->findOrFail($cart->customerId);

        $lines = $this->discounts->apply($this->prices->resolve($cart), $customer);

        return Quote::fromSubOrders($customer, $this->grouper->group($lines));
    }
}
