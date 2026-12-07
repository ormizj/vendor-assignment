<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customers', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        // No status column: there is no order lifecycle in scope (ASSESSMENTS.md D-23).
        Schema::create('orders', function (Blueprint $table) {
            $table->id();
            $table->foreignId('customer_id')->index()->constrained();
            $table->string('currency', 3);
            $table->unsignedBigInteger('subtotal');
            $table->unsignedBigInteger('discount_total');
            $table->unsignedBigInteger('total');
            $table->timestamps();
        });

        Schema::create('sub_orders', function (Blueprint $table) {
            $table->id();
            // order_id is covered by the unique index below, which starts with it.
            $table->foreignId('order_id')->constrained();
            $table->foreignId('vendor_id')->index()->constrained();
            $table->string('vendor_name'); // snapshot (D-29)
            $table->string('status'); // SubOrderStatus; the job's idempotency flag
            $table->unsignedBigInteger('subtotal');
            $table->unsignedBigInteger('discount_total');
            $table->unsignedBigInteger('total');
            $table->timestamps();
            $table->unique(['order_id', 'vendor_id']); // one sub-order per vendor per order
        });

        // Price and name snapshots taken when the order is placed (ASSESSMENTS.md D-04, D-29).
        Schema::create('order_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('sub_order_id')->index()->constrained();
            $table->foreignId('product_id')->index()->constrained();
            $table->string('product_name');
            $table->string('category_slug');
            $table->string('category_name');
            $table->foreignId('vendor_id')->index()->constrained();
            $table->unsignedInteger('quantity');
            $table->unsignedBigInteger('unit_price');
            $table->unsignedBigInteger('line_subtotal');
            $table->unsignedBigInteger('discount_total');
            $table->unsignedBigInteger('line_total');
        });

        Schema::create('order_item_discounts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_item_id')->index()->constrained();
            $table->string('rule_key');
            $table->string('label');
            $table->string('scope'); // DiscountScope
            $table->unsignedBigInteger('amount');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_item_discounts');
        Schema::dropIfExists('order_items');
        Schema::dropIfExists('sub_orders');
        Schema::dropIfExists('orders');
        Schema::dropIfExists('customers');
    }
};
