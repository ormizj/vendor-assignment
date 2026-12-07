import type { Cents } from '../api/types'
import { formatMoney } from '../lib/formatMoney'

interface MoneyProps {
  cents: Cents
  currency: string
  /** Shows the amount as a deduction ("−$12.00"). The sign is display only; the amount isn't changed. */
  deduction?: boolean
}

/** An amount from the API, formatted. Components never calculate money (00-mission.md). */
export function Money({ cents, currency, deduction = false }: MoneyProps) {
  return (
    <span className="money">
      {deduction ? '−' : ''}
      {formatMoney(cents, currency)}
    </span>
  )
}
