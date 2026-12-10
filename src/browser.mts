import $ from 'jquery'

import check from 'check-types'
import psl from 'psl'

import { 
  REXWaitForConfigurationMessage,
  REXWaitForConfigurationMessageResponse,
  REXPersistentEventMessage,
  REXGetIdentifierMessageResponse,
  DateString,
  REXMessage,
  REXMessageResponse
} from '@bric/rex-core/types'
import { REXClientModule, registerREXModule, injectREXSelectors } from '@bric/rex-core/browser'

import {
  REXPageManipulationConfiguration,
  REXPageManipulationObscurePage,
  REXPageElementRuleAction,
  REXPageElementAddClassRuleAction,
  REXPageManipulationEvaluateMessage,
  REXPageManipulationEvaluateMessageResponse,
  REXPageElementAddClassRuleConditionContent
} from './types.mjs'

// TODO add hinting of elements to expect to improve the obscure behavior

function pageArrivedMs():number {
  const navigation = window.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined

  return navigation?.responseStart ?? 0
}

class PageManipulationModule extends REXClientModule {
  configuration?:REXPageManipulationConfiguration
  refreshTimeout:number = 0
  debug:boolean = false
  
  rexSelectorsInjected:boolean = false

  constructor() {
    super()
  }

  toString():string {
    return 'PageManipulationModule'
  }

  urlContains(url:string, substring:string): boolean {
    if (substring.startsWith('this-extension:///')) {
      const actualSubstring = `chrome-extension://${chrome.runtime.id}/`

      const newSubstring = substring.replaceAll('this-extension:///', actualSubstring)

      return this.urlContains(url, newSubstring);
    }

    return url.toLowerCase().includes(substring.toLowerCase())
  }

  obscureUntilMatch(html:HTMLElement, selector:string, limitMs:number) {
    const remainingMs = limitMs - (window.performance.now() - pageArrivedMs())

    if (remainingMs <= 0 || document.querySelector(selector) !== null) {
      html.style.opacity = '1'

      return
    }

    html.style.opacity = '0'

    let revealTimeout = 0

    const observer = new MutationObserver(() => {
      if (document.querySelector(selector) !== null) {
        observer.disconnect()
        window.clearTimeout(revealTimeout)

        html.style.opacity = '1'
      }
    })

    revealTimeout = window.setTimeout(() => {
      observer.disconnect()

      html.style.opacity = '1'
    }, remainingMs)

    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true })
  }

  setup() {
    const waitMessage: REXWaitForConfigurationMessage = {
      messageType: 'waitForConfiguration',
      timeoutMs: 10000
    }
    chrome.runtime.sendMessage(waitMessage).then((response:REXMessageResponse[]) => {
      if (response[0] !== undefined) {
        const configuration = (response[0] as REXWaitForConfigurationMessageResponse).configuration

        this.configuration = ((configuration as any)['page_manipulation'] as REXPageManipulationConfiguration) // eslint-disable-line @typescript-eslint/no-explicit-any

        if (this.debug) {
          console.log(`[rex-page-manipulation] Got config...`)
          console.log(this.configuration)
        }

        const obscurePage = (this.configuration['obscure_page'] as REXPageManipulationObscurePage[])

        if (obscurePage !== undefined) {
          for (const obscure of obscurePage) {
            if (this.debug) {
              console.log(`[rex-page-manipulation] Checking if obscure rule ${obscure.base_url} is active...`)
            }

            let doObscure = false
            
            if (window.location.href.toLowerCase().includes(obscure.base_url.toLowerCase())) {
              doObscure = true
            }

            let skipPatterns = obscure.skip;

            if (check.array(skipPatterns) === false) {
              skipPatterns = []
            }

            for (const pattern of skipPatterns) {
              if (window.location.href.match(pattern) !== null) {
                console.log(`[rex-page-manipulation] Skipping obscure rule ${obscure.base_url} because of ${pattern}.`)

                doObscure = false
              }
            }

            if (doObscure) {
              if (this.debug) {
                console.log(`Initially obscuring ${window.location.href} for rule ${obscure.base_url}...`)
              }

              const body = document.querySelector('html')

              if (body !== null && obscure.wait_for !== undefined) {
                this.obscureUntilMatch(body, obscure.wait_for, obscure.delay ?? 1000)
              } else if (body !== null) {
                body.style.opacity = '0'

                if (obscure.delay !== undefined) {
                  window.setTimeout(() => {
                    body.style.opacity = '1'
                  }, obscure.delay)
                } else {
                  window.setTimeout(() => {
                    body.style.opacity = '1'
                  }, 1000)
                }
              }
            } else {
              const body = document.querySelector('html')

              if (body !== null && body.style.opacity === '0') {
                body.style.opacity = '1'
              }
            }
          }
        } else {
          const body = document.querySelector('html')

          if (body !== null) {
            body.style.opacity = '1'
          }
        }

        if (this.refreshTimeout == 0) {
          this.refreshTimeout = window.setTimeout(() => {
            this.applyConfiguration()

            this.refreshTimeout = 0
          }, 250)
        }

        if (this.configuration['enabled']) {
          const pageElements = this.configuration['page_elements']

          if (pageElements !== undefined) {
            let observe:boolean = false

            for (const elementRule of pageElements) {
              const baseUrl = elementRule['base_url']

              if (this.urlContains(window.location.href, baseUrl)) {
                observe = true

                break;
              }
            }

            if (observe) {
              new MutationObserver((mutationList, observer) => { // eslint-disable-line @typescript-eslint/no-unused-vars
                // console.log(`[rex-page-manipulation] Mutation: ${observer}`)
                // console.log(mutationList)
                
                if (this.refreshTimeout == 0) {
                  this.refreshTimeout = window.setTimeout(() => {
                    this.applyConfiguration()

                    this.refreshTimeout = 0
                  }, 250)
                }
              }).observe(document, {subtree: true, childList: true})
            }
          }
        }
      }
    }).catch((err:any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      console.log(`[rex-page-manipulation] Error unobscuring page: ${err}`)

      const body = document.querySelector('html')

      if (body !== null) {
        body.style.opacity = '1'
      }
    })
  }

  applyConfiguration() {
    if (this.configuration !== undefined) {
      if (this.configuration['debug'] === true) {
        this.debug = true
      } else {
        this.debug = false
      }

      if (this.configuration['enabled']) {
        if (this.rexSelectorsInjected === false) {
          injectREXSelectors()

          this.rexSelectorsInjected = true
        }

        const blockedCount:{[key: string]: number} = {}

        if (this.configuration['page_elements'] !== undefined) {
          for (const elementRule of this.configuration['page_elements']) {
            const baseUrl = elementRule['base_url']

            if (this.urlContains(window.location.href, baseUrl)) {
              // Apply rule

              if (this.debug) {
                console.log(`[rex-page-manipulation] Applying page manipulation rule to ${window.location.href}...`)
                console.log(elementRule)
              }

              elementRule.actions.forEach((action:REXPageElementRuleAction|REXPageElementAddClassRuleAction, ruleIndex) => {
                if (this.debug) {
                  console.log(`[rex-page-manipulation] Matches for ${action.selector}: ${$(action.selector).length}.`)
                }

                $(action.selector).each((index, element) => {
                  if (action.action === 'hide') {
                    if ($(element).attr('data-rex-prior-css-display') === undefined) {
                      const oldValue = $(element).css('display')

                      if (oldValue !== undefined) {
                        $(element).attr('data-rex-prior-css-display', oldValue)
                      }

                      $(element).css('display', 'none')

                      const key = `${action.selector}:hide`

                      if (blockedCount[key] === undefined) {
                        blockedCount[key] = 0
                      }

                      blockedCount[key] += 1
                    }

                    if (this.debug) {
                      console.log('[rex-page-manipulation] Hide element:')
                      console.log(action)
                      console.log($(element))
                    }
                  } else if (action.action == 'show') {
                    const originalValue = $(element).attr('data-rex-prior-css-display')

                    if (originalValue !== undefined) {
                      $(element).css('display', originalValue)
                      $(element).removeAttr('data-rex-prior-css-display')

                      const key = `${action.selector}:show`

                      if (blockedCount[key] === undefined) {
                        blockedCount[key] = 0
                      }

                      blockedCount[key] += 1
                    } else {
                      $(element).css('display', '')
                    }

                    if (this.debug) {
                      console.log('[rex-page-manipulation] Show element:')
                      console.log(action)
                      console.log($(element))
                    }
                  } else if (action.action == 'report') {
                    const originalValue = $(element).attr('data-rex-reported')

                    const key = `${action.selector}:report`

                    if (originalValue !== undefined) {
                      // Already recorded
                    } else {
                      $(element).attr('data-rex-reported', `${Date.now()}`)

                      if (blockedCount[key] === undefined) {
                        blockedCount[key] = 0
                      }

                      blockedCount[key] += 1
                    }

                    if (this.debug) {
                      console.log('[rex-page-manipulation] Report element:')
                      console.log(action)
                      console.log($(element))
                    }
                  } else if (action.action == 'add_class') {
                    const addClassAction:REXPageElementAddClassRuleAction = action as REXPageElementAddClassRuleAction

                    const attrKey = `data-rex-classes-added-${ruleIndex}`
                    const originalValue = $(element).attr(attrKey)

                    const key = `${addClassAction.selector}:add-class`

                    let exceptions = addClassAction.exceptions

                    if (exceptions === undefined) {
                      exceptions = []
                    }

                    if (originalValue !== undefined) {
                      // Already added
                    } else {
                      $(element).attr(attrKey, `${Date.now()}`)

                      const passes:boolean[] = []

                      if (check.array(addClassAction.conditions)) {
                        const toCheck = [...addClassAction.conditions]

                        const checkNextCondition = () => {
                          if (toCheck.length == 0) {
                            let matchAll = true

                            if (addClassAction.conditions_match === 'any') {
                              matchAll = false
                            }

                            if (matchAll && passes.includes(false)) {
                              console.log(`[rex-page-manipulation] FAIL-ALL: ${addClassAction['class_name']}`)
                            } else if (matchAll === false && passes.includes(true) === false) {
                              console.log(`[rex-page-manipulation] FAIL-ANY: ${addClassAction['class_name']}`)
                            } else {
                              console.log(`[rex-page-manipulation] PASS: ${addClassAction['class_name']}`)

                              $(element).addClass(addClassAction['class_name'])

                              if (blockedCount[key] === undefined) {
                                blockedCount[key] = 0
                              }

                              blockedCount[key] += 1
                            }
                          } else {
                            const condition = toCheck.pop()

                            if (condition === undefined) {
                              checkNextCondition()
                            } else {
                              const message:REXPageManipulationEvaluateMessage = {
                                messageType: 'pageManipulationEvaluate',
                                condition
                              }

                              const content = this.resolveContent(element, condition.content)

                              if (content === null || exceptions.includes(content)) {
                                passes.push(false)

                                checkNextCondition()
                              } else {
                                if (content !== undefined && content !== null) {
                                  message['content'] = content
                                }

                                chrome.runtime.sendMessage(message).then((response:REXMessageResponse[]) => {
                                  if (response[0] !== undefined) {
                                    passes.push((response[0] as REXPageManipulationEvaluateMessageResponse).value)
                                  }

                                  checkNextCondition()
                                })
                              }
                            }
                          }
                        }

                        checkNextCondition()
                      } else {
                        $(element).addClass(addClassAction['class_name'])

                        if (blockedCount[key] === undefined) {
                          blockedCount[key] = 0
                        }

                        blockedCount[key] += 1
                      }
                    }

                    if (this.debug) {
                      console.log('[rex-page-manipulation] Add class element:')
                      console.log(JSON.stringify(action, null, 2))
                    }
                  }
                })
              })
            } else {
              if (this.debug) {
                console.log(`[rex-page-manipulation] Skip applying page manipulation rules to ${window.location.href}...`)
              }
            }
          }

          this.markDoneWhenParsed()

          if ($.isEmptyObject(blockedCount) === false) {
            const fetchIdMessage:REXMessage = {
              messageType: 'getIdentifier'
            }

            chrome.runtime.sendMessage(fetchIdMessage).then((response:REXMessageResponse[]) => {
              if (response[0] !== undefined) {
                
                const persistMessage:REXPersistentEventMessage = {
                  messageType: 'persistEvent',
                  name: 'page-manipulation',
                  source: (response[0] as REXGetIdentifierMessageResponse).identifier, // TODO: Decide who gets to decide ID - caller or store
                  when: new DateString(new Date()),
                  payload: {
                    'url': window.location.href,
                    'updates': blockedCount
                  }
                }

                chrome.runtime.sendMessage(persistMessage).then((response:REXMessageResponse[]) => { // eslint-disable-line @typescript-eslint/no-unused-vars
                })
              }
            })
          }
        }
      }
    }
  }

  markDoneWhenParsed() {
    if (document.readyState !== 'loading') {
      document.documentElement.classList.add('rex-page-manipulation-done')
    }
  }

  resolveContent(element:HTMLElement, content:REXPageElementAddClassRuleConditionContent) {
    let value:string|null|undefined = null

    if (content === undefined) {
      return null
    }

    if (content.source !== undefined) {
      if (content.source === 'attr' && content.name !== undefined) {
        if (content.selector !== undefined) {
          value = $(element).find(content.selector).attr(content.name)
        } else {
          value = $(element).attr(content.name)
        }
      } else if (content.source === 'text') {
        value = $(element).text()
      }
    }

    if (value !== null && value !== undefined) {
      if (content.transform == 'domain') {
        for (const token of value.split(/\s+/)) {
          const url = URL.parse(token, window.location.href)

          if (url !== null) {
            return psl.get(url.hostname)
          }
        }
      } else if (content.transform == 'raw-url-domain') {
        for (const token of value.split(/\s+/)) {
          const url = URL.parse(token)

          if (url !== null) {
            return psl.get(url.hostname)
          }
        }
      } else if (content.transform == 'raw-url-host') {
        for (const token of value.split(/\s+/)) {
          const url = URL.parse(token)

          if (url !== null) {
            return url.hostname
          }
        }
      }
    }

    return null
  }
}

const plugin = new PageManipulationModule()

registerREXModule(plugin)

export default plugin
