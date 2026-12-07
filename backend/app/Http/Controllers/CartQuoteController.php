<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\QuoteCart;
use App\Http\Requests\CartRequest;
use App\Http\Resources\QuoteResource;

/**
 * A dry run of the full pricing pipeline: the review screen shows exactly what the order will charge,
 * and nothing is written (D-09).
 */
final class CartQuoteController extends Controller
{
    public function __invoke(CartRequest $request, QuoteCart $quoteCart): QuoteResource
    {
        return new QuoteResource($quoteCart->handle($request->toCartInput()));
    }
}
