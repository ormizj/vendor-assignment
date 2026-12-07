import type { Quote } from '../api/types'
import { Money } from './Money'

type TotalsProps = Pick<
  Quote,
  'subtotal' | 'discounts' | 'discount_total' | 'total' | 'currency'
> & {
  /** Names the group for assistive technology, for example "Cart totals". */
  label: string
}

/** An order's or a quote's totals, with the server's discount summary (D-33). Nothing is added up here. */
export function Totals({
  subtotal,
  discounts,
  discount_total,
  total,
  currency,
  label,
}: TotalsProps) {
  return (
    <dl className="totals" role="group" aria-label={label}>
      <div>
        <dt>Subtotal</dt>
        <dd>
          <Money cents={subtotal} currency={currency} />
        </dd>
      </div>
      {discounts.map((discount) => (
        <div key={`${discount.rule_key}:${discount.label}`} className="totals-discount">
          <dt>{discount.label}</dt>
          <dd>
            <Money cents={discount.amount} currency={currency} deduction />
          </dd>
        </div>
      ))}
      {discounts.length > 0 && (
        <div>
          <dt>Total discounts</dt>
          <dd>
            <Money cents={discount_total} currency={currency} deduction />
          </dd>
        </div>
      )}
      <div className="totals-total">
        <dt>Total</dt>
        <dd>
          <Money cents={total} currency={currency} />
        </dd>
      </div>
    </dl>
  )
}
