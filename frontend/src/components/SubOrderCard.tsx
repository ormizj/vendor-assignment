import { useId } from 'react'
import type { PlacedSubOrder, QuotedSubOrder, SubOrderStatus } from '../api/types'
import { LineItemsTable } from './LineItemsTable'
import { Money } from './Money'

const STATUS_LABELS: Record<SubOrderStatus, string> = {
  pending: 'Pending notification',
  notified: 'Vendor notified',
}

/**
 * The part of a quote or an order that one vendor fulfils. A placed sub-order also shows its status:
 * pending until NotifyVendorJob has run, then notified.
 */
export function SubOrderCard({
  subOrder,
  currency,
  lineErrors,
}: {
  subOrder: QuotedSubOrder | PlacedSubOrder
  currency: string
  lineErrors?: ReadonlyMap<number, string[]>
}) {
  const headingId = useId()

  return (
    <section className="sub-order" aria-labelledby={headingId}>
      <header className="sub-order-header">
        <h3 id={headingId}>{subOrder.vendor.name}</h3>
        {'status' in subOrder && (
          <span className={`status status-${subOrder.status}`}>
            {STATUS_LABELS[subOrder.status]}
          </span>
        )}
      </header>
      <LineItemsTable
        items={subOrder.items}
        currency={currency}
        caption={`Items from ${subOrder.vendor.name}`}
        lineErrors={lineErrors}
      />
      <dl className="sub-order-totals">
        <div>
          <dt>Vendor subtotal</dt>
          <dd>
            <Money cents={subOrder.subtotal} currency={currency} />
          </dd>
        </div>
        {subOrder.discount_total !== 0 && (
          <div>
            <dt>Vendor discounts</dt>
            <dd>
              <Money cents={subOrder.discount_total} currency={currency} deduction />
            </dd>
          </div>
        )}
        <div className="totals-total">
          <dt>Vendor total</dt>
          <dd>
            <Money cents={subOrder.total} currency={currency} />
          </dd>
        </div>
      </dl>
    </section>
  )
}
