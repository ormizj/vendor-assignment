import type { AppliedDiscount } from '../api/types'
import { Money } from './Money'

/** Applied discounts with the server's labels, such as "Electronics −10%", and amounts. */
export function DiscountList({
  discounts,
  currency,
}: {
  discounts: AppliedDiscount[]
  currency: string
}) {
  if (discounts.length === 0) return null

  return (
    <ul className="discount-list">
      {discounts.map((discount) => (
        <li key={`${discount.rule_key}:${discount.label}`}>
          <span>{discount.label}</span>{' '}
          <Money cents={discount.amount} currency={currency} deduction />
        </li>
      ))}
    </ul>
  )
}
