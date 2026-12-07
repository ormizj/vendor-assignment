import type { Cents } from '../api/types'

const formatters = new Map<string, Intl.NumberFormat>()

/**
 * Formats integer cents for display, for example 28785 → "$287.85". This is the SPA's only money helper,
 * and the division by 100 is display formatting, never a calculation: every amount comes from the API
 * (ASSESSMENTS.md D-02, D-09). The locale is fixed because the app has no i18n (00-mission.md).
 */
export function formatMoney(cents: Cents, currency: string): string {
  let formatter = formatters.get(currency)

  if (formatter === undefined) {
    formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency })
    formatters.set(currency, formatter)
  }

  return formatter.format(cents / 100)
}
