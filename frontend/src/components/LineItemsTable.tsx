import type { LineItem } from '../api/types'
import { DiscountList } from './DiscountList'
import { Money } from './Money'

/** One vendor's lines: what was bought, at which unit price, which discounts applied, and the totals. */
export function LineItemsTable({
  items,
  currency,
  caption,
  lineErrors,
}: {
  items: LineItem[]
  currency: string
  caption: string
  /** 422 messages by product id, shown under the product they name (D-47). */
  lineErrors?: ReadonlyMap<number, string[]>
}) {
  return (
    <table className="line-items">
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Product</th>
          <th scope="col" className="numeric">
            Qty
          </th>
          <th scope="col" className="numeric">
            Unit price
          </th>
          <th scope="col" className="numeric">
            Subtotal
          </th>
          <th scope="col">Discounts</th>
          <th scope="col" className="numeric">
            Line total
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.product.id}>
            <th scope="row">
              {item.product.name}
              <span className="category">{item.product.category.name}</span>
              {lineErrors?.get(item.product.id)?.map((message) => (
                <span key={message} className="field-error">
                  {message}
                </span>
              ))}
            </th>
            <td className="numeric">{item.quantity}</td>
            <td className="numeric">
              <Money cents={item.unit_price} currency={currency} />
            </td>
            <td className="numeric">
              <Money cents={item.line_subtotal} currency={currency} />
            </td>
            <td>
              {item.discounts.length === 0 ? (
                <span className="muted">None</span>
              ) : (
                <DiscountList discounts={item.discounts} currency={currency} />
              )}
            </td>
            <td className="numeric">
              <Money cents={item.line_total} currency={currency} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
