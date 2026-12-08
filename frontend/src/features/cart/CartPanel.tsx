import { Link } from 'react-router'
import type { LineItem, Product, Quote, VendorRef } from '../../api/types'
import { DiscountList } from '../../components/DiscountList'
import { EmptyState } from '../../components/EmptyState'
import { ErrorMessage } from '../../components/ErrorMessage'
import { Money } from '../../components/Money'
import { Spinner } from '../../components/Spinner'
import { Totals } from '../../components/Totals'
import { CATALOGUE_CURRENCY } from '../../lib/formatMoney'
import { useChosenCustomer, useCustomers } from '../checkout/useCustomers'
import { UNCONFIRMED_ORDER_TITLE, usePlaceOrder } from '../checkout/usePlaceOrder'
import { quoteInput, useQuote } from '../checkout/useQuote'
import { errorsForCart, errorsForLine } from '../checkout/validationErrors'
import { QuantityControl } from './QuantityControl'
import { useCart } from './useCart'

/** How long the cart waits after the last edit before asking for a new quote (D-44). */
export const QUOTE_DELAY_MS = 300

interface QuotedLine {
  vendor: VendorRef
  item: LineItem
}

/** The quote's line for each product. A lookup, not a calculation: every figure is the server's. */
function linesByProduct(quote: Quote | undefined): Map<number, QuotedLine> {
  const lines = new Map<number, QuotedLine>()
  for (const subOrder of quote?.sub_orders ?? []) {
    for (const item of subOrder.items) lines.set(item.product.id, { vendor: subOrder.vendor, item })
  }
  return lines
}

/**
 * The cart, priced live by the server (D-44): each line shows its vendor, unit price, discounts and total
 * from the latest quote, and a 422 appears next to the line it names (D-47).
 *
 * While an order is being placed the cart can't change: a change would clear the key the request was sent
 * with, and an order that may have been placed would lose its safe retry (D-47).
 */
export function CartPanel({ products }: { products: Product[] | undefined }) {
  const { cart, dispatch } = useCart()
  const customer = useChosenCustomer()
  const customers = useCustomers()
  const submit = usePlaceOrder()
  const quote = useQuote(quoteInput(cart, customer), QUOTE_DELAY_MS)
  const quoted = linesByProduct(quote.data)
  const isUpdating = quote.isLoading && quote.data !== undefined
  // The cart still holds the key of an attempt that was sent but never confirmed: it failed without a
  // 422, or the page was reloaded while it ran (D-45). A success clears the key, and so does any change.
  const hasUnconfirmedOrder =
    cart.checkout_key !== null && !submit.isPending && submit.error?.status !== 422

  return (
    <section className="cart-panel" aria-labelledby="cart-heading">
      <h2 id="cart-heading">Cart</h2>

      {cart.items.length === 0 ? (
        <EmptyState>Your cart is empty. Add a product to start an order.</EmptyState>
      ) : (
        <>
          {submit.isPending && (
            <p role="status" className="updating">
              Placing your order… The cart can't be changed until it's done.
            </p>
          )}
          {hasUnconfirmedOrder && (
            <div role="alert" className="error-message">
              <p className="error-title">{UNCONFIRMED_ORDER_TITLE}</p>
              {submit.error !== undefined && <p>{submit.error.message}</p>}
              <p>
                <Link to="/review">Review and retry</Link>. Changing the cart starts a new order.
              </p>
            </div>
          )}
          <ul className={isUpdating ? 'cart-lines is-updating' : 'cart-lines'}>
            {cart.items.map((line, index) => {
              const product = products?.find((candidate) => candidate.id === line.product_id)
              const priced = quoted.get(line.product_id)
              // The quote names the product too, for when the catalogue failed to load.
              const name =
                product?.name ?? priced?.item.product.name ?? `Product #${line.product_id}`
              const lineErrors = errorsForLine(quote.error, index)

              return (
                <li key={line.product_id} className="cart-line">
                  <div className="cart-line-header">
                    <span className="cart-line-name">{name}</span>
                    <button
                      type="button"
                      className="link-button"
                      aria-label={`Remove ${name} from cart`}
                      disabled={submit.isPending}
                      onClick={() => dispatch({ type: 'remove', productId: line.product_id })}
                    >
                      Remove
                    </button>
                  </div>
                  {priced !== undefined && quote.data !== undefined ? (
                    <p className="cart-line-offer">
                      {priced.vendor.name} ·{' '}
                      <Money cents={priced.item.unit_price} currency={quote.data.currency} /> each
                    </p>
                  ) : (
                    product?.best_offer != null && (
                      <p className="cart-line-offer">
                        {product.best_offer.vendor.name} ·{' '}
                        <Money
                          cents={product.best_offer.unit_price}
                          currency={CATALOGUE_CURRENCY}
                        />{' '}
                        each
                      </p>
                    )
                  )}
                  <QuantityControl
                    productName={name}
                    quantity={line.quantity}
                    disabled={submit.isPending}
                    onChange={(quantity) =>
                      dispatch({ type: 'setQuantity', productId: line.product_id, quantity })
                    }
                  />
                  {priced !== undefined && quote.data !== undefined && (
                    <div className="cart-line-pricing">
                      <DiscountList
                        discounts={priced.item.discounts}
                        currency={quote.data.currency}
                      />
                      <p className="cart-line-total">
                        Line total{' '}
                        <Money cents={priced.item.line_total} currency={quote.data.currency} />
                      </p>
                    </div>
                  )}
                  {lineErrors.map((message) => (
                    <p key={message} className="field-error">
                      {message}
                    </p>
                  ))}
                </li>
              )
            })}
          </ul>

          <div className="cart-summary">
            {customer === null ? (
              customers.data === undefined && customers.isLoading ? (
                <Spinner label="Loading customers…" />
              ) : (
                <p className="prompt">Choose a customer to see your prices and discounts.</p>
              )
            ) : quote.error?.status === 422 ? (
              <div role="alert" className="error-message">
                <p className="error-title">This cart can't be ordered yet.</p>
                {errorsForCart(quote.error).map((message) => (
                  <p key={message}>{message}</p>
                ))}
                {errorsForCart(quote.error).length === 0 && <p>Fix the lines marked above.</p>}
              </div>
            ) : quote.error !== undefined ? (
              <ErrorMessage
                error={quote.error}
                title="Couldn't price your cart."
                onRetry={quote.reload}
              />
            ) : quote.data === undefined ? (
              <Spinner label="Pricing your cart…" />
            ) : (
              <>
                {isUpdating && (
                  <p role="status" className="updating">
                    Updating prices…
                  </p>
                )}
                <div className={isUpdating ? 'is-updating' : undefined} aria-live="polite">
                  <Totals {...quote.data} label="Cart totals" />
                </div>
                <Link to="/review" className="button primary">
                  Review order
                </Link>
              </>
            )}
          </div>
        </>
      )}
    </section>
  )
}
