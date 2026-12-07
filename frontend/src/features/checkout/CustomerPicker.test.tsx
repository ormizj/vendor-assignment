import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../api/client'
import { customers } from '../../test/fixtures'
import { renderWithProviders, storeCart, storedCart } from '../../test/renderApp'
import { CustomerPicker } from './CustomerPicker'

beforeEach(() => {
  vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
})

describe('CustomerPicker', () => {
  it('starts with no customer chosen', async () => {
    renderWithProviders(<CustomerPicker />)

    const picker = screen.getByRole('combobox', { name: 'Customer' })
    await screen.findByRole('option', { name: 'Noah New' })

    expect(picker).toHaveDisplayValue('Choose a customer…')
  })

  it('marks the customers the API says are loyal', async () => {
    renderWithProviders(<CustomerPicker />)

    expect(
      await screen.findByRole('option', { name: 'Dana Loyal (loyal customer)' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Noah New' })).toBeInTheDocument()
  })

  it('puts the chosen customer in the cart', async () => {
    const { user } = renderWithProviders(<CustomerPicker />)
    await screen.findByRole('option', { name: 'Noah New' })

    await user.selectOptions(screen.getByRole('combobox', { name: 'Customer' }), 'Noah New')

    expect(storedCart()).toMatchObject({ customer_id: 2 })
  })

  it('treats a stored customer the API no longer lists as none', async () => {
    storeCart({ customer_id: 99, items: [], checkout_key: null })
    renderWithProviders(<CustomerPicker />)
    await screen.findByRole('option', { name: 'Noah New' })

    expect(screen.getByRole('combobox', { name: 'Customer' })).toHaveDisplayValue(
      'Choose a customer…',
    )
  })
})
