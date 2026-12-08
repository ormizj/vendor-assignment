import { useId, useState } from 'react'
import { MAX_QUANTITY, MIN_QUANTITY, isValidQuantity } from './cartReducer'

interface QuantityControlProps {
  productName: string
  quantity: number
  onChange: (quantity: number) => void
  /** True while an order is being placed: the cart can't change under it (D-47). */
  disabled?: boolean
}

/**
 * − / input / + for one line. The quantity stays a whole number from 1 to 9999, the API's limits (D-21);
 * removing a line is its own button, never quantity 0 (60-react.md). While a typed value is invalid it is
 * left in the field with a hint, and leaving the field puts the last valid quantity back.
 */
export function QuantityControl({
  productName,
  quantity,
  onChange,
  disabled = false,
}: QuantityControlProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const hintId = useId()
  const draftIsInvalid = draft !== null && !isValidQuantity(Number(draft))

  return (
    <div className="quantity-control">
      <button
        type="button"
        aria-label={`Decrease quantity of ${productName}`}
        disabled={disabled || quantity <= MIN_QUANTITY}
        onClick={() => onChange(quantity - 1)}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={MIN_QUANTITY}
        max={MAX_QUANTITY}
        step={1}
        disabled={disabled}
        aria-label={`Quantity of ${productName}`}
        aria-invalid={draftIsInvalid}
        aria-describedby={draftIsInvalid ? hintId : undefined}
        value={draft ?? String(quantity)}
        onChange={(event) => {
          const text = event.target.value
          setDraft(text)
          if (text !== '' && isValidQuantity(Number(text))) onChange(Number(text))
        }}
        onBlur={() => setDraft(null)}
      />
      <button
        type="button"
        aria-label={`Increase quantity of ${productName}`}
        disabled={disabled || quantity >= MAX_QUANTITY}
        onClick={() => onChange(quantity + 1)}
      >
        +
      </button>
      {draftIsInvalid && (
        <span id={hintId} className="field-hint" role="status">
          Enter a whole number from {MIN_QUANTITY} to {MAX_QUANTITY}.
        </span>
      )}
    </div>
  )
}
