import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'
import { LOG_FILE } from './env'

/** The context NotifyVendorJob logs with each "Vendor notified of sub-order" line (D-08). */
export interface VendorNotification {
  order_id: number
  sub_order_id: number
  vendor_id: number
  vendor_name: string
  item_count: number
  total: number
}

/** Where laravel.log ends now, so a test reads only the lines written after it. */
export function logOffset(): number {
  return existsSync(LOG_FILE) ? statSync(LOG_FILE).size : 0
}

/** The lines written to storage/logs/laravel.log since `offset`. */
export function logLinesSince(offset: number): string[] {
  if (!existsSync(LOG_FILE)) return []
  const size = statSync(LOG_FILE).size
  if (size <= offset) return []
  const buffer = Buffer.alloc(size - offset)
  const fd = openSync(LOG_FILE, 'r')
  try {
    readSync(fd, buffer, 0, buffer.length, offset)
  } finally {
    closeSync(fd)
  }
  return buffer.toString('utf8').split('\n').filter(Boolean)
}

// The suite's server and worker run with APP_ENV=e2e, so its lines can't be mistaken for a developer's
// ("local.INFO") or Pest's ("testing.INFO") in the shared log.
const NOTIFICATION = /^\[[^\]]+\] e2e\.INFO: Vendor notified of sub-order (\{.*\})\s*$/

/** The vendor notifications logged since `offset`, with their context decoded. */
export function vendorNotificationsSince(offset: number): VendorNotification[] {
  return logLinesSince(offset).flatMap((line) => {
    const match = NOTIFICATION.exec(line)
    return match?.[1] === undefined ? [] : [JSON.parse(match[1]) as VendorNotification]
  })
}
