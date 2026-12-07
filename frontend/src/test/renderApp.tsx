import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router'
import App from '../App'
import { CartProvider } from '../features/cart/CartProvider'
import { CART_STORAGE_KEY } from '../features/cart/cartStorage'
import type { CartState } from '../features/cart/cartReducer'
import { CustomersProvider } from '../features/checkout/CustomersProvider'
import { PlaceOrderProvider } from '../features/checkout/PlaceOrderProvider'

/** Puts a cart in localStorage, where CartProvider reads it on mount. */
export function storeCart(cart: CartState): void {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart))
}

export function storedCart(): unknown {
  const stored = localStorage.getItem(CART_STORAGE_KEY)
  return stored === null ? null : JSON.parse(stored)
}

/** The whole app at a URL, with the API mocked by the caller at the api/client.ts boundary. */
export function renderApp(path = '/') {
  return {
    user: userEvent.setup(),
    ...render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    ),
  }
}

/** One component inside the app's providers. */
export function renderWithProviders(ui: ReactElement, path = '/') {
  return {
    user: userEvent.setup(),
    ...render(
      <MemoryRouter initialEntries={[path]}>
        <CartProvider>
          <CustomersProvider>
            <PlaceOrderProvider>{ui}</PlaceOrderProvider>
          </CustomersProvider>
        </CartProvider>
      </MemoryRouter>,
    ),
  }
}
