import { Link } from 'react-router'
import type { ApiError } from '../../api/client'
import { EmptyState } from '../../components/EmptyState'
import { ErrorMessage } from '../../components/ErrorMessage'
import { OrderBreakdown } from '../../components/OrderBreakdown'
import { PageHeading } from '../../components/PageHeading'
import { Spinner } from '../../components/Spinner'
import { useCart } from '../cart/useCart'
import { useChosenCustomer, useCustomers } from './useCustomers'
import { usePlaceOrder } from './usePlaceOrder'
import { quoteInput, useQuote } from './useQuote'
import { errorsByProduct } from './validationErrors'

/**
 * Frontend 4 and 5: the order as the server will price it, grouped by vendor, and the button that places
 * it. The page asks for a fresh quote when it opens, so it never shows figures from an earlier cart (D-44).
 */
export function ReviewPage() {
  const { cart } = useCart()
  const customer = useChosenCustomer()
  const customers = useCustomers()
  const input = quoteInput(cart, customer)
  const quote = useQuote(input, 0)
  const submit = usePlaceOrder()

  return (
    <div className="review-page">
      <PageHeading>Review your order</PageHeading>
      {content()}
    </div>
  )

  function content() {
    if (cart.items.length === 0) {
      return (
        <EmptyState>
          Your cart is empty. <Link to="/">Go to the shop</Link>
        </EmptyState>
      )
    }

    if (customer === null) {
      if (customers.data === undefined && customers.isLoading) {
        return <Spinner label="Loading customers…" />
      }
      return <p className="prompt">Choose a customer above to see your prices and discounts.</p>
    }

    if (quote.error !== undefined) {
      return (
        <>
          <ErrorMessage
            error={quote.error}
            title={
              quote.error.status === 422
                ? "This cart can't be ordered yet."
                : "Couldn't price your order."
            }
            onRetry={quote.error.status === 422 ? undefined : quote.reload}
          />
          <p>
            <Link to="/">Back to the cart</Link>
          </p>
        </>
      )
    }

    if (quote.data === undefined) return <Spinner label="Pricing your order…" />

    return (
      <>
        <p>
          Ordering as <strong>{quote.data.customer.name}</strong>. Prices, discounts and totals are
          calculated by the server.
        </p>
        <OrderBreakdown
          quote={quote.data}
          isUpdating={quote.isLoading}
          lineErrors={errorsByProduct(submit.error, cart.items)}
        />
        <form
          className="place-order"
          aria-busy={submit.isPending}
          onSubmit={(event) => {
            event.preventDefault()
            retry()
          }}
        >
          {submit.error !== undefined && <SubmitError error={submit.error} onRetry={retry} />}
          <button
            type="submit"
            className="primary"
            disabled={input === null || quote.isLoading || submit.isPending}
          >
            {submit.isPending ? 'Placing order…' : 'Place order'}
          </button>
          {submit.isPending ? (
            // Leaving mid-request would hide the outcome of an order that may already be placed.
            <span className="muted" aria-disabled="true">
              Back to the cart
            </span>
          ) : (
            <Link to="/">Back to the cart</Link>
          )}
        </form>
      </>
    )
  }

  function retry() {
    if (input !== null) submit.placeOrder(input)
  }
}

/**
 * Why the order wasn't placed. A 422 means the cart must change first. Anything else may have reached the
 * server, so the retry sends the same Idempotency-Key and can't place the order twice (D-38, D-47).
 */
function SubmitError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  if (error.status === 422) {
    return <ErrorMessage error={error} title="Your order wasn't placed." />
  }

  return (
    <ErrorMessage
      error={error}
      title="We couldn't confirm your order. Retrying is safe: it won't be placed twice."
      onRetry={onRetry}
      retryLabel="Retry placing the order"
    />
  )
}
