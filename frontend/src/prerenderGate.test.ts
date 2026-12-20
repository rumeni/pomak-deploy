// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { detectLanguage } from './i18n'
import { LANDING_INJECT_SCRIPT, PRERENDER_ATTRIBUTE, landingTemplateId } from './prerenderGate'

function page(path = '/') {
  window.history.replaceState(null, '', path)
  document.body.innerHTML = '<div id="root"></div>'
    + `<template id="${landingTemplateId('sr-Latn')}"><main>sr</main></template>`
    + `<template id="${landingTemplateId('en')}"><main>en</main></template>`
}

function runInline() {
  new Function(LANDING_INJECT_SCRIPT)()
  return document.getElementById('root')!
}

function languages(list: string[]) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(list)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(list[0] ?? '')
}

beforeEach(() => {
  localStorage.clear()
  window.matchMedia = ((query: string) => ({ matches: false, media: query })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  vi.restoreAllMocks()
  delete (window as { Capacitor?: unknown }).Capacitor
})

describe('landing prerender inline script', () => {
  it.each([
    [['sr-RS']], [['hr-HR', 'en']], [['de-DE', 'en-US']], [['de-DE']], [['en-GB', 'sr']], [[]],
  ])('picks the language the app will render for %j', (list) => {
    languages(list)
    page()
    const root = runInline()
    expect(root.getAttribute(PRERENDER_ATTRIBUTE)).toBe(detectLanguage())
    expect(root.textContent).toBe(detectLanguage() === 'en' ? 'en' : 'sr')
  })

  it('follows a language chosen on the site', () => {
    languages(['en-US'])
    localStorage.setItem('pomak.lang', 'sr-Latn')
    page()
    expect(runInline().getAttribute(PRERENDER_ATTRIBUTE)).toBe('sr-Latn')
    expect(detectLanguage()).toBe('sr-Latn')
  })

  it('leaves #root empty on any other address', () => {
    page('/prijava')
    expect(runInline().childNodes).toHaveLength(0)
  })

  it.each(['pomak.session-id', 'pomak.refresh'])('leaves #root empty for a signed-in browser (%s)', (key) => {
    localStorage.setItem(key, 'x')
    page()
    expect(runInline().childNodes).toHaveLength(0)
  })

  it('leaves #root empty in the installed web app', () => {
    window.matchMedia = ((query: string) => ({ matches: query === '(display-mode: standalone)', media: query })) as unknown as typeof window.matchMedia
    page()
    expect(runInline().childNodes).toHaveLength(0)
  })

  it('leaves #root empty in the Android app', () => {
    (window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true }
    page()
    expect(runInline().childNodes).toHaveLength(0)
  })
})
