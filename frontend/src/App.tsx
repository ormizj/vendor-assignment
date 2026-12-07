import { Link, Route, Routes } from 'react-router'
import { NotFoundPage } from './components/NotFoundPage'
import { CartProvider } from './features/cart/CartProvider'
import { CustomerPicker } from './features/checkout/CustomerPicker'
import { CustomersProvider } from './features/checkout/CustomersProvider'
import { PlaceOrderProvider } from './features/checkout/PlaceOrderProvider'
import { ReviewPage } from './features/checkout/ReviewPage'
import { OrderPage } from './features/orders/OrderPage'
import { ShopPage } from './features/products/ShopPage'

/** The providers, the header and the routes (ASSESSMENTS.md D-43). The router is supplied by main.tsx. */
export default function App() {
  return (
    <CartProvider>
      <CustomersProvider>
        <PlaceOrderProvider>
          <header className="site-header">
            <Link to="/" className="site-title">
              Multi-vendor shop
            </Link>
            <CustomerPicker />
          </header>
          <main className="site-main">
            <Routes>
              <Route path="/" element={<ShopPage />} />
              <Route path="/review" element={<ReviewPage />} />
              <Route path="/orders/:orderId" element={<OrderPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </main>
        </PlaceOrderProvider>
      </CustomersProvider>
    </CartProvider>
  )
}
