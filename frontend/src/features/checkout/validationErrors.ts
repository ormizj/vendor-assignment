import type { ApiError } from '../../api/client'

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
