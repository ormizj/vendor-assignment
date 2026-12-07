import type { Cents } from '../api/types'

const formatters = new Map<string, Intl.NumberFormat>()

/**
 * Formats integer cents for display, for example 28785 → "$287.85". This is the SPA's only money helper,
 * and the division by 100 is display formatting, never a calculation: every amount comes from the API
 * (ASSESSMENTS.md D-02, D-09). The locale is fixed because the app has no i18n (00-mission.md). Dividing by 100 assumes a currency
 * with two decimal places, which holds for the app's single currency, USD (D-02).
 */
export function formatMoney(cents: Cents, currency: string): string {
  let formatter = formatters.get(currency)

  if (formatter === undefined) {
    formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency })
    formatters.set(currency, formatter)
  }

  return formatter.format(cents / 100)
}

/**
 * The currency of catalogue prices. GET /api/products sends unit prices without one, because the app has a
 * single currency (D-02); quotes and orders carry their own `currency`, and those screens use it.
 */
export const CATALOGUE_CURRENCY = 'USD'
