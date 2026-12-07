import type { Quote } from '../api/types'
import { SubOrderCard } from './SubOrderCard'
import { Totals } from './Totals'

/**
 * A quote or a placed order, grouped by vendor, with the order totals. The review screen and the order
 * screen both use it, because the two responses share one shape (ASSESSMENTS.md D-33). Every amount is
 * shown as the server sent it.
 */
export function OrderBreakdown({
  quote,
  isUpdating = false,
}: {
  quote: Quote
  isUpdating?: boolean
}) {
  return (
    <div
      className={isUpdating ? 'order-breakdown is-updating' : 'order-breakdown'}
      aria-busy={isUpdating}
    >
      <h2>By vendor</h2>
      {quote.sub_orders.map((subOrder) => (
        <SubOrderCard key={subOrder.vendor.id} subOrder={subOrder} currency={quote.currency} />
      ))}
      <h2>Order total</h2>
      <Totals {...quote} />
    </div>
  )
}
