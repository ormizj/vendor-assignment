# Multi-vendor order processing

A Laravel API (`backend/`) and a React + TypeScript SPA (`frontend/`) for multi-vendor orders: lowest
vendor price per product, one sub-order per vendor, a queued vendor notification per sub-order, and a
dynamic discount rule engine. The brief is in [`ASSIGNMENT.md`](ASSIGNMENT.md); every design decision and
the alternatives we rejected are in [`ASSESSMENTS.md`](ASSESSMENTS.md). How the backend works (the request
lifecycle, the data model, the pricing and discount pipeline, and the vendor notifications) is in
[`docs/BACKEND-ARCHITECTURE.md`](docs/BACKEND-ARCHITECTURE.md).

## Prerequisites
- PHP 8.4 and Composer. The quickest install on macOS is Laravel's
  [php.new](https://php.new): `/bin/bash -c "$(curl -fsSL https://php.new/install/mac/8.4)"`
- Node.js 20 or later (for the frontend)
- No database server: the backend uses SQLite, and the queue uses the `database` driver.

## Backend
```sh
cd backend
composer install
cp .env.example .env
php artisan key:generate
touch database/database.sqlite
php artisan migrate:fresh --seed
php artisan serve            # http://localhost:8000
```

In a second terminal, run the queue worker that processes the vendor notifications:
```sh
cd backend
php artisan queue:work
```

### Tests and quality checks
```sh
cd backend
php artisan test
vendor/bin/pint --test
vendor/bin/phpstan analyse --memory-limit=1G
```

## Frontend
Not scaffolded yet.
