import { Link } from 'react-router'
import { PageHeading } from './PageHeading'

export function NotFoundPage() {
  return (
    <>
      <PageHeading>Page not found</PageHeading>
      <p>
        <Link to="/">Back to the shop</Link>
      </p>
    </>
  )
}
