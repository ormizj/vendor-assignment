import type { ApiError } from '../../api/client'
import type { CartLine } from '../../api/types'

/**
 * Where a 422 belongs (ASSESSMENTS.md D-47). The API names a line's field by its position in the request,
 * such as `items.1.product_id`, and the SPA sends the lines in cart order, so position N is cart line N.
 */
export function errorsForLine(error: ApiError | undefined, index: number): string[] {
  if (error?.status !== 422) return []
  const prefix = `items.${index}.`
  return unique(
    Object.entries(error.errors)
      .filter(([field]) => field.startsWith(prefix))
      .flatMap(([, messages]) => messages),
  )
}

/**
 * The same line errors keyed by product, for screens that show the lines grouped by vendor rather than in
 * cart order (the review page). `items` is the cart that was sent.
 */
export function errorsByProduct(
  error: ApiError | undefined,
  items: CartLine[],
): Map<number, string[]> {
  const byProduct = new Map<number, string[]>()
  items.forEach((line, index) => {
    const messages = errorsForLine(error, index)
    if (messages.length > 0) byProduct.set(line.product_id, messages)
  })
  return byProduct
}

/** The 422 messages that belong to the cart as a whole (`items`, `customer_id`, …), not to one line. */
export function errorsForCart(error: ApiError | undefined): string[] {
  if (error?.status !== 422) return []
  return unique(
    Object.entries(error.errors)
      .filter(([field]) => !/^items\.\d+\./.test(field))
      .flatMap(([, messages]) => messages),
  )
}

function unique(messages: string[]): string[] {
  return [...new Set(messages)]
}
