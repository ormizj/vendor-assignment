<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
| An optional Idempotency-Key makes placing an order safe to retry (ASSESSMENTS.md D-38). Both columns stay
| null for an order placed without a key.
*/
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            // The unique index is the lock: a repeat of the key, even a concurrent one, can't insert a second order.
            $table->string('idempotency_key')->nullable()->unique();
            // sha256 of the cart the key was first sent with, so the key can't be reused for another cart.
            $table->string('idempotency_fingerprint', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropUnique(['idempotency_key']);
            $table->dropColumn(['idempotency_key', 'idempotency_fingerprint']);
        });
    }
};
