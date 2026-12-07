<?php

declare(strict_types=1);

namespace App\Http\Requests;

use App\Data\CartInput;
use App\Data\CartLine;
use App\Rules\HasAvailableOffer;
use Illuminate\Foundation\Http\FormRequest;

/**
 * The cart, shared by POST /api/cart/quote and POST /api/orders so both accept exactly the same input
 * (docs/BACKEND-ARCHITECTURE.md §5.1).
 */
class CartRequest extends FormRequest
{
    /** The most lines a cart may have: Shopify's cart limit (D-34). */
    public const int MAX_LINES = 500;

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'items' => ['required', 'array', 'min:1', 'max:'.self::MAX_LINES],
            // bail: each bad product id gets exactly one message. A repeated id is rejected, not merged (D-14).
            'items.*.product_id' => ['bail', 'required', 'integer', 'distinct', 'exists:products,id', new HasAvailableOffer],
            // An input-sanity limit (D-21). The order subtotal cap keeps the discount maths inside 64-bit integers (D-28).
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:9999'],
        ];
    }

    /** The validated cart as a typed DTO; lines keep the order the client sent. */
    public function toCartInput(): CartInput
    {
        $lines = [];

        foreach ($this->array('items') as $item) {
            $lines[] = new CartLine((int) $item['product_id'], (int) $item['quantity']);
        }

        return new CartInput($this->integer('customer_id'), $lines);
    }
}
