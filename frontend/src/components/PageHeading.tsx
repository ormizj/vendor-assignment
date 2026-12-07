import { type ReactNode, useEffect, useRef } from 'react'

/**
 * A page's h1. It takes focus when the page opens, so keyboard and screen-reader users land at the top of
 * the new page after a client-side navigation, as they would after a full page load.
 */
export function PageHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    ref.current?.focus()
  }, [])

  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  )
}
