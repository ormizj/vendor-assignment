<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vendors', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        Schema::create('categories', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            // The discount config is keyed by slug (ASSESSMENTS.md D-19).
            $table->string('slug')->unique();
        });

        Schema::create('products', function (Blueprint $table) {
            $table->id();
            $table->foreignId('category_id')->index()->constrained();
            $table->string('name');
        });

        Schema::create('vendor_offers', function (Blueprint $table) {
            $table->id();
            // product_id is covered by the unique index and the price index below, both of which start with it.
            $table->foreignId('product_id')->constrained();
            $table->foreignId('vendor_id')->index()->constrained();
            $table->unsignedBigInteger('price'); // cents
            $table->unique(['product_id', 'vendor_id']);
            $table->index(['product_id', 'price']); // lowest-price lookup
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('vendor_offers');
        Schema::dropIfExists('products');
        Schema::dropIfExists('categories');
        Schema::dropIfExists('vendors');
    }
};
