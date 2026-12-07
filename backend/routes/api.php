<?php

declare(strict_types=1);

use App\Http\Controllers\CartQuoteController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\ProductController;
use Illuminate\Support\Facades\Route;

// JSON API consumed by the React SPA. Endpoints: .claude/rules/70-api-contract.md

Route::get('products', [ProductController::class, 'index']);
Route::get('customers', [CustomerController::class, 'index']);
Route::post('cart/quote', CartQuoteController::class);
Route::post('orders', [OrderController::class, 'store']);
Route::get('orders/{order}', [OrderController::class, 'show'])->whereNumber('order');
