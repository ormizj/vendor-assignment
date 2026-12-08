import { existsSync, rmSync } from 'node:fs'
import { quote } from '../../support/api'
import { artisanWith, php, resetDatabase } from '../../support/backend'
import { API_URL, RULES_CONFIG_CACHE } from '../../support/env'
import { expect, test } from '../../support/fixtures'
import { NOAH, PRODUCTS } from '../../support/seed'
import { definition } from '../../support/ui'

/**
 * ASSIGNMENT backend 7 and the bonus: discount rules are bound and resolved dynamically, so a new rule is
 * one class plus one line in config/discounts.php, with no change to the engine, the order pipeline or
 * the frontend (D-05, D-16, D-48).
 *
 * The suite's API reads a cached config from RULES_CONFIG_CACHE when that file exists. This test writes
 * one: the real config, plus Tests\Fixtures\FakeOrderRule (the Pest suite's flat $1 order rule) appended
 * to discounts.rules. The config files and the developer's app are never touched, and the file is deleted
 * at the end, which puts the API back on config/*.php.
 */
test.beforeEach(() => resetDatabase())
test.afterEach(() => rmSync(RULES_CONFIG_CACHE, { force: true }))

/** A cart no production rule touches: Noah isn't loyal, and one Notebook is under every threshold. */
const PLAIN_CART = {
  customer_id: NOAH.id,
  items: [{ product_id: PRODUCTS.notebook.id, quantity: 1 }],
}
const FAKE = { rule_key: 'fake', label: 'Fake −$1', scope: 'order', amount: 100 }

function registerFakeRule(): void {
  // The real config, cached as `php artisan config:cache` caches it, but written to the suite's own path,
  // never to bootstrap/cache/config.php, which the developer's app would read too.
  artisanWith({ APP_CONFIG_CACHE: RULES_CONFIG_CACHE }, 'config:cache')
  // The one line a developer would add to config/discounts.php.
  php(`
    $path = ${JSON.stringify(RULES_CONFIG_CACHE)};
    $config = require $path;
    $config['discounts']['rules'][] = Tests\\Fixtures\\FakeOrderRule::class;
    file_put_contents($path, '<?php return '.var_export($config, true).';'.PHP_EOL);
    return true;
  `)
}

test(
  'applies a rule added only in config: to the quote, the placed order, and the screen, with no code change',
  { tag: ['@A-BE7', '@D-05', '@D-16', '@D-48'] },
  async ({ page, shop, playwright }) => {
    const api = await playwright.request.newContext({
      baseURL: API_URL,
      extraHTTPHeaders: { Accept: 'application/json' },
    })
    const before = await quote(api, PLAIN_CART)
    expect([before.subtotal, before.discount_total, before.total]).toEqual([500, 0, 500])

    registerFakeRule()
    expect(existsSync(RULES_CONFIG_CACHE)).toBe(true)

    // The API: the new rule competes in stage 2 like loyalty and is split onto the line.
    const after = await quote(api, PLAIN_CART)
    expect([after.subtotal, after.discount_total, after.total]).toEqual([500, 100, 400])
    expect(after.discounts).toEqual([FAKE])
    expect(after.sub_orders[0]?.items[0]?.discounts).toEqual([FAKE])

    // The screen: the frontend shows the server's label, so a new rule needs no frontend change.
    await shop.open()
    await shop.chooseCustomer('Noah New')
    await shop.add('Notebook')
    await expect(shop.cartLine('Notebook').getByRole('listitem')).toHaveText(['Fake −$1 −$1.00'])
    await expect(definition(shop.cartTotals, 'Fake −$1')).toHaveText('−$1.00')
    await expect(definition(shop.cartTotals, 'Total')).toHaveText('$4.00')

    // The placed order stores it like any other discount.
    await shop.reviewLink.click()
    await page.getByRole('button', { name: 'Place order' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Order #4' })).toBeVisible()
    await expect(definition(shop.orderTotals, 'Fake −$1')).toHaveText('−$1.00')

    // Taking the line out of config takes the rule away again.
    rmSync(RULES_CONFIG_CACHE)
    const removed = await quote(api, PLAIN_CART)
    expect(removed.discounts).toEqual([])
    await api.dispose()
  },
)
