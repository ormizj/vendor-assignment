import type { Product } from '../../api/types'
import { EmptyState } from '../../components/EmptyState'
import { Money } from '../../components/Money'
import { CATALOGUE_CURRENCY } from '../../lib/formatMoney'
import { QuantityControl } from './QuantityControl'
import { useCart } from './useCart'

/** The cart: one line per product, in the order added, with quantity controls and explicit removal. */
export function CartPanel({ products }: { products: Product[] | undefined }) {
  const { cart, dispatch } = useCart()

  return (
    <section className="cart-panel" aria-labelledby="cart-heading">
      <h2 id="cart-heading">Cart</h2>

      {cart.items.length === 0 ? (
        <EmptyState>Your cart is empty. Add a product to start an order.</EmptyState>
      ) : (
        <ul className="cart-lines">
          {cart.items.map((line) => {
            const product = products?.find((candidate) => candidate.id === line.product_id)
            const name = product?.name ?? `Product #${line.product_id}`

            return (
              <li key={line.product_id} className="cart-line">
                <div className="cart-line-header">
                  <span className="cart-line-name">{name}</span>
                  <button
                    type="button"
                    className="link-button"
                    aria-label={`Remove ${name} from cart`}
                    onClick={() => dispatch({ type: 'remove', productId: line.product_id })}
                  >
                    Remove
                  </button>
                </div>
                {product?.best_offer != null && (
                  <p className="cart-line-offer">
                    {product.best_offer.vendor.name} ·{' '}
                    <Money cents={product.best_offer.unit_price} currency={CATALOGUE_CURRENCY} />{' '}
                    each
                  </p>
                )}
                <QuantityControl
                  productName={name}
                  quantity={line.quantity}
                  onChange={(quantity) =>
                    dispatch({ type: 'setQuantity', productId: line.product_id, quantity })
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
