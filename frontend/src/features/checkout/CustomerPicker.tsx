import { ErrorMessage } from '../../components/ErrorMessage'
import { useCart } from '../cart/useCart'
import { useChosenCustomer, useCustomers } from './useCustomers'
import { usePlaceOrder } from './usePlaceOrder'

/**
 * Stands in for signing in (ASSESSMENTS.md D-07). It starts empty, so nobody gets a loyalty discount they
 * didn't choose (D-46). Whether a customer is loyal comes from the API; the discount itself only ever
 * appears in a quote.
 */
export function CustomerPicker() {
  const { dispatch } = useCart()
  const { data: customers, error, isLoading, reload } = useCustomers()
  const chosen = useChosenCustomer()
  const { isPending: isPlacingOrder } = usePlaceOrder()

  if (error !== undefined) {
    return <ErrorMessage error={error} title="Couldn't load the customers." onRetry={reload} />
  }

  let placeholder = 'Choose a customer…'
  if (customers === undefined) placeholder = 'Loading customers…'
  else if (customers.length === 0) placeholder = 'No customers yet'

  return (
    <div className="customer-picker">
      <label htmlFor="customer">Customer</label>
      <select
        id="customer"
        value={chosen === null ? '' : String(chosen.id)}
        // Locked while an order is pending: a new customer would clear the key the request was sent
        // with, and a failure would lose its message and its safe retry (D-47).
        disabled={(customers === undefined && isLoading) || isPlacingOrder}
        onChange={(event) =>
          dispatch({
            type: 'setCustomer',
            customerId: event.target.value === '' ? null : Number(event.target.value),
          })
        }
      >
        <option value="">{placeholder}</option>
        {customers?.map((customer) => (
          <option key={customer.id} value={customer.id}>
            {customer.is_loyal ? `${customer.name} (loyal customer)` : customer.name}
          </option>
        ))}
      </select>
    </div>
  )
}
