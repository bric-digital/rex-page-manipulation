import { test, expect } from './fixtures.js';

const startupDelay = 2500

const waitLimitMs = 4000

const pageURL = 'http://localhost:3000/obscure/page.html'
const readyPageURL = 'http://localhost:3000/obscure/ready.html'
const slowPageURL = 'http://localhost:3000/obscure/slow.html?delay_ms=2000'
const latePageURL = 'http://localhost:3000/obscure/slow.html?delay_ms=4500'

function recordOpacityChanges() {
  window.opacityChanges = []

  new MutationObserver(() => {
    const html = document.documentElement

    if (html === null) {
      return
    }

    const opacity = html.style.opacity
    const changes = window.opacityChanges

    if (changes.length === 0 || changes[changes.length - 1].opacity !== opacity) {
      changes.push({ atMs: window.performance.now(), opacity: opacity })
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] })
}

function opacityChanges(page) {
  return page.evaluate(() => window.opacityChanges)
}

function responseStartMs(page) {
  return page.evaluate(() => window.performance.getEntriesByType('navigation')[0].responseStart)
}

function firstChangeTo(changes, opacity) {
  return changes.find((change) => change.opacity === opacity)
}

test.describe('REX Page Manipulation: obscure_page with wait_for', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(recordOpacityChanges)

    await page.waitForTimeout(startupDelay)
  })

  test('reveals the page as soon as the wait_for element matches', async ({ page }) => {
    await page.goto(pageURL)

    await expect.poll(async () => firstChangeTo(await opacityChanges(page), '0')).toBeDefined()

    const readyAtMs = await page.evaluate(() => {
      document.documentElement.classList.add('ready')

      return window.performance.now()
    })

    await expect.poll(async () => firstChangeTo(await opacityChanges(page), '1')).toBeDefined()

    const revealed = firstChangeTo(await opacityChanges(page), '1')

    expect(revealed.atMs - readyAtMs).toBeLessThan(500)
    expect(revealed.atMs).toBeLessThan(waitLimitMs)
  })

  test('reveals the page at the delay counted from when the page started to arrive', async ({ page }) => {
    await page.goto(slowPageURL)

    await expect.poll(async () => firstChangeTo(await opacityChanges(page), '1'), { timeout: 10000 }).toBeDefined()

    const changes = await opacityChanges(page)
    const hidden = firstChangeTo(changes, '0')
    const revealed = firstChangeTo(changes, '1')
    const arrivedAtMs = await responseStartMs(page)

    expect(hidden).toBeDefined()
    expect(revealed.atMs - arrivedAtMs).toBeGreaterThanOrEqual(waitLimitMs - 50)
    expect(revealed.atMs - arrivedAtMs).toBeLessThan(waitLimitMs + 250)
  })

  test('does not hide a page where the wait_for element already matches', async ({ page }) => {
    await page.goto(readyPageURL)

    await page.waitForTimeout(3000)

    expect(firstChangeTo(await opacityChanges(page), '0')).toBeUndefined()
  })

  test('hides a page that starts to arrive after the delay has passed, until the delay from its arrival', async ({ page }) => {
    await page.goto(latePageURL, { timeout: 15000 })

    await expect.poll(async () => firstChangeTo(await opacityChanges(page), '1'), { timeout: 10000 }).toBeDefined()

    const changes = await opacityChanges(page)
    const revealed = firstChangeTo(changes, '1')
    const arrivedAtMs = await responseStartMs(page)

    expect(firstChangeTo(changes, '0')).toBeDefined()
    expect(revealed.atMs - arrivedAtMs).toBeGreaterThanOrEqual(waitLimitMs - 50)
  })
})
