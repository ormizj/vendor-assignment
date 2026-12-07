<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\PlaceOrder;
use App\Http\Requests\PlaceOrderRequest;
use App\Http\Resources\OrderResource;
use App\Models\Order;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\Response;

final class OrderController extends Controller
{
    /** A repeated Idempotency-Key answers with the order it already placed, marked as a replay (D-38). */
    public function store(PlaceOrderRequest $request, PlaceOrder $placeOrder): JsonResponse
    {
        $placed = $placeOrder->handle($request->toCartInput(), $request->idempotencyKey());

        $response = (new OrderResource($placed->order))->response()->setStatusCode(Response::HTTP_CREATED);

        if ($placed->replayed) {
            $response->headers->set('Idempotent-Replayed', 'true');
        }

        return $response;
    }

    /** An unknown id is a JSON 404 (ModelNotFoundException); the route only accepts ids of 1 to 18 digits. */
    public function show(int $order): OrderResource
    {
        return new OrderResource(Order::query()->withDetails()->findOrFail($order));
    }
}
