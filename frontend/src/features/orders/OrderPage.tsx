import { Link, useParams } from 'react-router'
import { api } from '../../api/client'
import { ErrorMessage } from '../../components/ErrorMessage'
import { OrderBreakdown } from '../../components/OrderBreakdown'
import { PageHeading } from '../../components/PageHeading'
import { Spinner } from '../../components/Spinner'
import { useRequest } from '../../lib/useRequest'

/** The API's order route takes 1 to 18 digits (D-27); anything else can't be an order. */
const ORDER_ID = /^\d{1,18}$/

/**
 * Frontend 6: a placed order and its vendor sub-orders, read from GET /api/orders/{id}, so the page works
 * after a reload or from a shared link (D-33, D-43). Refresh reads it again, to show a sub-order move from
 * pending to notified once NotifyVendorJob has run.
 */
export function OrderPage() {
  const { orderId = '' } = useParams()
  const isOrderId = ORDER_ID.test(orderId)
  const order = useRequest(isOrderId ? `order:${orderId}` : null, (signal) =>
    api.getOrder(orderId, signal),
  )

  return (
    <div className="order-page">
      <PageHeading>
        {order.data === undefined ? 'Your order' : `Order #${order.data.id}`}
      </PageHeading>
      {content()}
      <p>
        <Link to="/">Continue shopping</Link>
      </p>
    </div>
  )

  function content() {
    if (!isOrderId) return <p role="alert">Order not found.</p>

    if (order.data === undefined) {
      if (order.error !== undefined) {
        return (
          <ErrorMessage
            error={order.error}
            onRetry={order.error.status === 404 ? undefined : order.reload}
          />
        )
      }
      return <Spinner label="Loading your order…" />
    }

    return (
      <>
        <p className="order-meta">
          Placed{' '}
          <time dateTime={order.data.placed_at}>
            {new Date(order.data.placed_at).toLocaleString('en-US', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </time>{' '}
          for <strong>{order.data.customer.name}</strong>. Each vendor receives its own sub-order
          and is notified in the background.
        </p>
        <div className="order-actions">
          <button type="button" onClick={order.reload} disabled={order.isLoading}>
            {order.isLoading ? 'Refreshing…' : 'Refresh status'}
          </button>
        </div>
        <OrderBreakdown quote={order.data} isUpdating={order.isLoading} />
      </>
    )
  }
}
