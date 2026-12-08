import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Where the isolated end-to-end stack lives (ASSESSMENTS.md D-51). It never touches the developer's
 * servers (8000, 5173) or database (database.sqlite): it has its own ports, its own SQLite file and its own
 * APP_ENV, so its log lines read "e2e.INFO" in the shared storage/logs/laravel.log.
 */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const BACKEND_DIR = join(ROOT, 'backend')
export const FRONTEND_DIR = join(ROOT, 'frontend')
export const LOG_FILE = join(BACKEND_DIR, 'storage', 'logs', 'laravel.log')
export const E2E_DATABASE = join(BACKEND_DIR, 'database', 'e2e.sqlite')

/**
 * Where the suite's API looks for a cached config (APP_CONFIG_CACHE). It doesn't exist, so the API reads
 * config/*.php as usual, until a test writes one there to register an extra discount rule (D-05, D-51).
 * Only the suite's own server is given this path.
 */
export const RULES_CONFIG_CACHE = join(tmpdir(), 'vendor-assignment-e2e-config.php')

export const API_PORT = 8100
export const SPA_PORT = 5180
export const API_URL = `http://127.0.0.1:${API_PORT}`
export const SPA_URL = `http://localhost:${SPA_PORT}`

/** The environment every artisan command of the suite runs with: the server, the seeder and the worker. */
export const BACKEND_ENV: Record<string, string> = {
  APP_ENV: 'e2e',
  // Production-like errors: a 404 or 500 must never carry a stack trace (70-api-contract.md).
  APP_DEBUG: 'false',
  DB_CONNECTION: 'sqlite',
  DB_DATABASE: E2E_DATABASE,
  // The real asynchronous path: jobs wait in the jobs table until the suite runs the worker.
  QUEUE_CONNECTION: 'database',
  LOG_CHANNEL: 'single',
  // php.new installs PHP and Composer here (CLAUDE.md).
  PATH: `${join(homedir(), '.config', 'herd-lite', 'bin')}:${process.env.PATH ?? ''}`,
}
