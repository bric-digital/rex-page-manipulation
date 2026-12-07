import { test, expect } from './fixtures.js';

const startupDelay = 2500

const linksPageURL = 'http://localhost:3000/hashes/links.html'

function recordClassesAtMarker() {
  new MutationObserver((mutations, observer) => {
    const html = document.documentElement

    if (html !== null && html.classList.contains('rex-page-manipulation-done')) {
      observer.disconnect()

      window.classesAtMarker = document.querySelector('#link-0').className
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] })
}

test.describe('REX Page Manipulation: done marker', () => {
  test('the page is marked done once its classes are added', async ({ page }) => {
    await page.addInitScript(recordClassesAtMarker)

    await page.waitForTimeout(startupDelay)

    await page.goto(linksPageURL)

    await expect(page.locator('html')).toContainClass('rex-page-manipulation-done')

    const classesAtMarker = await page.evaluate(() => window.classesAtMarker)

    expect(classesAtMarker.split(' ')).toContain('no_conditions')
  })
})
