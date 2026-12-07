import { describe, expect, it } from 'vitest'
import { formatMoney } from './formatMoney'

describe('formatMoney', () => {
  it.each([
    [28785, '$287.85'],
    [0, '$0.00'],
    [5, '$0.05'],
    [99999999, '$999,999.99'],
  ])('formats %i cents as %s', (cents, expected) => {
    expect(formatMoney(cents, 'USD')).toBe(expected)
  })
})
