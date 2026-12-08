import { execFileSync } from 'node:child_process'
import { BACKEND_DIR, BACKEND_ENV } from './env'

/** Runs an artisan command against the end-to-end database and returns its output. */
export function artisan(...args: string[]): string {
  return artisanWith({}, ...args)
}

/** The same, with extra environment variables for this one command. */
export function artisanWith(env: Record<string, string>, ...args: string[]): string {
  return execFileSync('php', ['artisan', ...args], {
    cwd: BACKEND_DIR,
    env: { ...process.env, ...BACKEND_ENV, ...env },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

/** Drops every table and seeds the catalogue again: orders 1–3, Dana loyal, Noah new (D-39). */
export function resetDatabase(): void {
  artisan('migrate:fresh', '--seed', '--force')
}

/** Runs every queued job, then stops: what `php artisan queue:work` does for the vendor notifications. */
export function runQueue(): void {
  artisan('queue:work', '--stop-when-empty')
}

const MARKER = '__E2E_RESULT__'

/**
 * Runs PHP inside the application, through Eloquent, so model events (VendorOfferObserver) still fire.
 * The suite uses it only for what no endpoint can do: change a price, rename a product, take an offer
 * away, or count rows. `code` must `return` a JSON-encodable value. It is always a literal written in a
 * test, never outside input: it runs as PHP inside the app.
 */
export function php<T = unknown>(code: string): T {
  const output = artisan(
    'tinker',
    '--execute',
    `echo '${MARKER}'.json_encode((function () { ${code} })());`,
  )
  const start = output.lastIndexOf(MARKER)
  if (start === -1) throw new Error(`tinker printed no result:\n${output}`)
  // Only the marker's own line: anything tinker prints after it (a notice, a prompt) is not the result.
  const result = output.slice(start + MARKER.length).split('\n')[0] ?? ''
  return JSON.parse(result.trim()) as T
}

/** Row counts of the tables an order writes, and of the queue. */
export interface RowCounts {
  orders: number
  sub_orders: number
  order_items: number
  order_item_discounts: number
  jobs: number
}

export function rowCounts(): RowCounts {
  return php<RowCounts>(`
    return [
      'orders' => DB::table('orders')->count(),
      'sub_orders' => DB::table('sub_orders')->count(),
      'order_items' => DB::table('order_items')->count(),
      'order_item_discounts' => DB::table('order_item_discounts')->count(),
      'jobs' => DB::table('jobs')->count(),
    ];
  `)
}
