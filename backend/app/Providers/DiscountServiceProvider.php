<?php

declare(strict_types=1);

namespace App\Providers;

use App\Discounts\DiscountEngine;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\ServiceProvider;

/**
 * Binds the discount rules dynamically (assignment backend requirement 7, ASSESSMENTS.md D-05): the
 * classes listed in config('discounts.rules') are tagged 'discount.rules', and the engine receives
 * them through tagged(), in config order. Adding a rule never touches this class or the engine.
 */
class DiscountServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->tag(Config::array('discounts.rules'), 'discount.rules');

        $this->app->bind(
            DiscountEngine::class,
            fn (Application $app): DiscountEngine => new DiscountEngine($app->tagged('discount.rules')),
        );
    }
}
