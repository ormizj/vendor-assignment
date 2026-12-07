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
        // integer:strict takes only JSON integers: never true, "12" or 12.0 (D-37). `list` rejects an object
        // for items. bail: each bad id or quantity gets exactly one message.
        return [
            'customer_id' => ['bail', 'required', 'integer:strict', 'exists:customers,id'],
            'items' => ['bail', 'required', 'array', 'list', 'min:1', 'max:'.self::MAX_LINES],
            // A repeated id is rejected, not merged (D-14).
            'items.*.product_id' => ['bail', 'required', 'integer:strict', 'distinct', 'exists:products,id', new HasAvailableOffer],
            // An input-sanity limit (D-21). The order subtotal cap keeps the discount maths inside 64-bit integers (D-28).
            'items.*.quantity' => ['bail', 'required', 'integer:strict', 'min:1', 'max:9999'],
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
