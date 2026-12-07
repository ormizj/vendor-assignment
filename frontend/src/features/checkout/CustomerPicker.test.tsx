import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../../api/client'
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

  it('shows an error with a retry that works when the customers fail to load', async () => {
    vi.spyOn(api, 'getCustomers')
      .mockRejectedValueOnce(new ApiError(500, 'The server had a problem. Please try again.'))
      .mockResolvedValueOnce(customers)
    const { user } = renderWithProviders(<CustomerPicker />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load the customers.")
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('option', { name: 'Noah New' })).toBeInTheDocument()
  })

  it('says so when there are no customers', async () => {
    vi.spyOn(api, 'getCustomers').mockResolvedValue([])
    renderWithProviders(<CustomerPicker />)

    expect(await screen.findByRole('option', { name: 'No customers yet' })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(1)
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
