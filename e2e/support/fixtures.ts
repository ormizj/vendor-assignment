import { test as base, expect } from '@playwright/test'
import { ShopUi } from './ui'

interface Fixtures {
  /** The app's screens, reached by role and label. */
  shop: ShopUi
  /**
   * Set to true in a test that provokes a failed request on purpose: the browser logs "Failed to load
   * resource" for it. Everywhere else a console error or an uncaught exception fails the test.
   */
  allowConsoleErrors: boolean
  consoleGuard: void
}

export const test = base.extend<Fixtures>({
  allowConsoleErrors: [false, { option: true }],

  shop: async ({ page }, use) => {
    await use(new ShopUi(page))
  },

  consoleGuard: [
    async ({ page, allowConsoleErrors }, use) => {
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(`Uncaught: ${error.message}`))
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') {
          problems.push(`console.${message.type()}: ${message.text()}`)
        }
      })
      await use()
      const unexpected = allowConsoleErrors
        ? problems.filter((problem) => !problem.includes('Failed to load resource'))
        : problems
      expect(unexpected, 'the page logged no errors or warnings').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
