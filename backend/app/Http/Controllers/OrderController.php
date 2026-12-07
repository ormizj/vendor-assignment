<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\PlaceOrder;
use App\Http\Requests\CartRequest;
use App\Http\Resources\OrderResource;
use App\Models\Order;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\Response;

final class OrderController extends Controller
{
    public function store(CartRequest $request, PlaceOrder $placeOrder): JsonResponse
    {
        return (new OrderResource($placeOrder->handle($request->toCartInput())))
            ->response()
            ->setStatusCode(Response::HTTP_CREATED);
    }

    /** An unknown id is a JSON 404 (ModelNotFoundException); the route only accepts numeric ids. */
    public function show(int $order): OrderResource
    {
        return new OrderResource(Order::query()->withDetails()->findOrFail($order));
    }
}
