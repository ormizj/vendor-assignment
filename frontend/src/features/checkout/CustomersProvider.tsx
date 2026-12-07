import type { ReactNode } from 'react'
import { api } from '../../api/client'
import { useRequest } from '../../lib/useRequest'
import { CustomersContext } from './useCustomers'

export function CustomersProvider({ children }: { children: ReactNode }) {
  const customers = useRequest('customers', (signal) => api.getCustomers(signal))

  return <CustomersContext value={customers}>{children}</CustomersContext>
}
