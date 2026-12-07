import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { api } from './api/client'
import { customers, products } from './test/fixtures'
import { renderApp } from './test/renderApp'

describe('App', () => {
  it('opens on the shop', async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue(products)
    vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
    renderApp('/')

    expect(screen.getByRole('heading', { level: 1, name: 'Shop' })).toBeInTheDocument()
    expect(await screen.findByRole('row', { name: /^Headphones/ })).toBeInTheDocument()
  })

  it('answers an unknown URL with a not-found page', () => {
    vi.spyOn(api, 'getCustomers').mockResolvedValue(customers)
    renderApp('/nowhere')

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })
})
