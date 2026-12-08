import type { Product } from '../../api/types'
import { EmptyState } from '../../components/EmptyState'
import { ErrorMessage } from '../../components/ErrorMessage'
import { Money } from '../../components/Money'
import { Spinner } from '../../components/Spinner'
import { CATALOGUE_CURRENCY } from '../../lib/formatMoney'
import type { RequestState } from '../../lib/useRequest'
import { useCart } from '../cart/useCart'
import { usePlaceOrder } from '../checkout/usePlaceOrder'

/**
 * The catalogue with each product's winning offer: the vendor and unit price an order would be charged
 * (ASSESSMENTS.md D-32). A product nobody sells is listed but can't be added, and nothing can be added
 * while an order is being placed (D-47).
 */
export function ProductList({ products }: { products: RequestState<Product[]> }) {
  const { dispatch } = useCart()
  const { isPending: isPlacingOrder } = usePlaceOrder()
  const { data, error, isLoading, reload } = products

  if (error !== undefined) {
    return <ErrorMessage error={error} title="Couldn't load the products." onRetry={reload} />
  }
  if (data === undefined) return isLoading ? <Spinner label="Loading products…" /> : null
  if (data.length === 0) return <EmptyState>There are no products yet.</EmptyState>

  return (
    <table className="product-list">
      <caption>Products, each at its best vendor price</caption>
      <thead>
        <tr>
          <th scope="col">Product</th>
          <th scope="col">Category</th>
          <th scope="col">Vendor</th>
          <th scope="col" className="numeric">
            Unit price
          </th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {data.map((product) => (
          <tr key={product.id}>
            <th scope="row">{product.name}</th>
            <td>{product.category.name}</td>
            <td>{product.best_offer?.vendor.name ?? 'No vendor'}</td>
            <td className="numeric">
              {product.best_offer === null ? (
                'Not available'
              ) : (
                <Money cents={product.best_offer.unit_price} currency={CATALOGUE_CURRENCY} />
              )}
            </td>
            <td>
              {product.best_offer === null ? (
                <button type="button" disabled aria-label={`${product.name} is unavailable`}>
                  Unavailable
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={`Add ${product.name} to cart`}
                  disabled={isPlacingOrder}
                  onClick={() => dispatch({ type: 'add', productId: product.id })}
                >
                  Add
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
