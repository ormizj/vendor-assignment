---
paths:
  - "backend/app/Jobs/**"
  - "backend/app/Actions/**"
  - "backend/app/Services/**"
  - "backend/config/queue.php"
---

# Jobs and queue

- `NotifyVendorJob implements ShouldQueue`, using `Queueable` and `SerializesModels`. It receives the
  `SubOrder` model; the job loads any relations it needs itself.
- Set `public int $tries` and `public array $backoff` explicitly.
- **Dispatch after commit:** dispatch inside the order transaction with `->afterCommit()`, or implement
  `ShouldQueueAfterCommit`. A job must never run for a sub-order that was rolled back.
- Dispatch **one job per sub-order**, never one per order or one per item. A replayed order (a repeated
  `Idempotency-Key`, D-38) creates no sub-order, so it queues nothing.
- **Simulated notification:** `Log::info('Vendor notified of sub-order', [...])` on the default stack
  channel, which writes to `storage/logs/laravel.log`. The context includes `order_id`, `sub_order_id`,
  `vendor_id`, `vendor_name`, `item_count` and `total` (in cents). Never use `echo`, `dump` or `dd`.
- **Make the job idempotent:** the job is safe to retry. If the sub-order is already marked as notified,
  return early. Otherwise, mark it notified after logging.
- Demo driver: `QUEUE_CONNECTION=database`. The README documents `php artisan queue:work`, and says where to
  look in `laravel.log`.
- In tests, use `Queue::fake()` to check dispatching. Test the job's `handle()` directly with `Log::spy()`.
