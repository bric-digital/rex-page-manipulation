import { test, expect } from './fixtures.js';

const startupDelay = 2500

const waitLimitMs = 4000

const pageURL = 'http://localhost:3000/obscure/page.html'
const skippedPageURL = 'http://localhost:3000/obscure/page.html?skip=1'
const delayOnlyPageURL = 'http://localhost:3000/obscure-delay/page.html'
const errorPageURL = 'http://localhost:3000/obscure-error/page.html'
const noRulePageURL = 'http://localhost:3000/index.html'

const delaysKey = 'rex-page-manipulation-obscure-delays'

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

function markRevealedByFallback() {
  new MutationObserver((mutations, observer) => {
    const html = document.documentElement

    if (html !== null) {
      observer.disconnect()

      html.classList.add('rex-page-revealed')
      html.setAttribute('data-rex-revealed-ms', '7')
      html.setAttribute('data-rex-revealed-by', 'fallback')
    }
  }).observe(document, { childList: true })
}

function opacityChanges(page) {
  return page.evaluate(() => window.opacityChanges)
}

function revealMark(page) {
  return page.evaluate(() => {
    const html = document.documentElement

    return {
      revealed: html.classList.contains('rex-page-revealed'),
      ms: html.getAttribute('data-rex-revealed-ms'),
      by: html.getAttribute('data-rex-revealed-by')
    }
  })
}

async function waitForRevealMark(page) {
  await expect.poll(async () => (await revealMark(page)).revealed, { timeout: 10000 }).toBe(true)

  return await revealMark(page)
}

test.describe('REX Page Manipulation: reveal mark', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(recordOpacityChanges)

    await page.waitForTimeout(startupDelay)
  })

  test('a match reveal marks the page as match', async ({ page }) => {
    await page.goto(pageURL)

    await expect.poll(async () => (await opacityChanges(page)).some((change) => change.opacity === '0')).toBe(true)

    await page.evaluate(() => document.documentElement.classList.add('ready'))

    const mark = await waitForRevealMark(page)

    expect(mark.by).toBe('match')
    expect(Number(mark.ms)).toBeGreaterThanOrEqual(0)
    expect(Number(mark.ms)).toBeLessThan(waitLimitMs)
    expect(Number.isInteger(Number(mark.ms))).toBe(true)
  })

  test('a deadline reveal marks the page as deadline', async ({ page }) => {
    await page.goto(pageURL)

    const mark = await waitForRevealMark(page)

    expect(mark.by).toBe('deadline')
    expect(Number(mark.ms)).toBeGreaterThanOrEqual(waitLimitMs - 50)
    expect(Number(mark.ms)).toBeLessThan(waitLimitMs + 500)
  })

  test('a rule without wait_for marks the page as deadline', async ({ page }) => {
    await page.goto(delayOnlyPageURL)

    const mark = await waitForRevealMark(page)

    expect(mark.by).toBe('deadline')
  })

  test('a page with no obscure rule is marked no_rule', async ({ page }) => {
    await page.goto(noRulePageURL)

    const mark = await waitForRevealMark(page)

    expect(mark.by).toBe('no_rule')
  })

  test('a page that was never hidden keeps its own opacity', async ({ page }) => {
    await page.goto(noRulePageURL)

    await waitForRevealMark(page)

    expect(await page.evaluate(() => document.documentElement.style.opacity)).toBe('')
  })

  test('a skipped page is marked no_rule', async ({ page }) => {
    await page.goto(skippedPageURL)

    const mark = await waitForRevealMark(page)

    expect(mark.by).toBe('no_rule')
  })

  test('an error while applying the rules marks the page error', async ({ page }) => {
    await page.goto(errorPageURL)

    const mark = await waitForRevealMark(page)

    expect(mark.by).toBe('error')
  })

  test('the hide is claimed while it is active', async ({ page }) => {
    await page.goto(pageURL)

    await expect.poll(async () => (await opacityChanges(page)).some((change) => change.opacity === '0')).toBe(true)

    expect(await page.evaluate(() => document.documentElement.getAttribute('data-rex-obscure-active'))).toBe('true')
  })

  test('a page already revealed is never hidden again and keeps its first mark', async ({ page }) => {
    await page.addInitScript(markRevealedByFallback)

    await page.goto(pageURL)

    await page.waitForTimeout(waitLimitMs + 500)

    expect((await opacityChanges(page)).some((change) => change.opacity === '0')).toBe(false)
    expect(await revealMark(page)).toEqual({ revealed: true, ms: '7', by: 'fallback' })
  })

  test('control: the same page without an earlier reveal is hidden', async ({ page }) => {
    await page.goto(pageURL)

    await page.waitForTimeout(1000)

    expect((await opacityChanges(page)).some((change) => change.opacity === '0')).toBe(true)
  })

  test('rule delays are saved for the content loader', async ({ page, serviceWorker }) => {
    await page.goto(pageURL)

    await expect.poll(async () => {
      const stored = await serviceWorker.evaluate((key) => chrome.storage.local.get(key), delaysKey)

      return stored[delaysKey]
    }).toEqual({
      'https://archive.org/': 1500,
      'http://localhost:3000/obscure/': 4000,
      'http://localhost:3000/obscure-delay/': 1000,
      'http://localhost:3000/obscure-error/': 1000
    })
  })
})
