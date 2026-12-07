import type { ApiError } from '../api/client'

interface ErrorMessageProps {
  error: ApiError
  /** A short sentence saying what failed; the API's own message follows it. */
  title?: string
  onRetry?: () => void
  retryLabel?: string
}

/** A failed request: what failed, the API's message and field errors, and a retry where it makes sense. */
export function ErrorMessage({
  error,
  title,
  onRetry,
  retryLabel = 'Try again',
}: ErrorMessageProps) {
  const details = [...new Set(Object.values(error.errors).flat())].filter(
    (detail) => detail !== error.message,
  )

  return (
    <div role="alert" className="error-message">
      {title !== undefined && <p className="error-title">{title}</p>}
      <p>{error.message}</p>
      {details.length > 0 && (
        <ul>
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
      {onRetry !== undefined && (
        <button type="button" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  )
}
