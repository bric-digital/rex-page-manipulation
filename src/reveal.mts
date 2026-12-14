export type RevealReason = 'match' | 'deadline' | 'no_rule' | 'error'

export const REVEALED_CLASS = 'rex-page-revealed'

export const OBSCURE_DELAYS_KEY = 'rex-page-manipulation-obscure-delays'

export function msSinceResponseStart():number {
  const navigation = window.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined

  return window.performance.now() - (navigation?.responseStart ?? 0)
}

export function isRevealed(html:HTMLElement):boolean {
  return html.classList.contains(REVEALED_CLASS)
}

export function revealPage(html:HTMLElement, reason:RevealReason) {
  if (isRevealed(html)) {
    return
  }

  html.style.opacity = '1'
  html.classList.add(REVEALED_CLASS)
  html.setAttribute('data-rex-revealed-ms', `${Math.round(msSinceResponseStart())}`)
  html.setAttribute('data-rex-revealed-by', reason)
}

export function claimHide(html:HTMLElement) {
  html.setAttribute('data-rex-obscure-active', 'true')
}

export function saveObscureDelays(rules:{base_url:string, delay?:number}[]):Promise<void> {
  const delays:{[baseUrl:string]: number} = {}

  for (const rule of rules) {
    if (typeof rule.delay === 'number') {
      delays[rule.base_url] = rule.delay
    }
  }

  return chrome.storage.local.set({ [OBSCURE_DELAYS_KEY]: delays })
}
