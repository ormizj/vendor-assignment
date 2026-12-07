import { api } from '../../api/client'
import { PageHeading } from '../../components/PageHeading'
import { useRequest } from '../../lib/useRequest'
import { CartPanel } from '../cart/CartPanel'
import { ProductList } from './ProductList'

/** Frontend 1 and 2: browse the products and build the cart. */
export function ShopPage() {
  const products = useRequest('products', (signal) => api.getProducts(signal))

  return (
    <div className="shop-page">
      <div className="shop-products">
        <PageHeading>Shop</PageHeading>
        <ProductList products={products} />
      </div>
      <CartPanel products={products.data} />
    </div>
  )
}
