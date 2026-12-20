// Prerenders the public landing page into dist/index.html after `vite build`.
//
// The page is rendered once per language into <template> elements in <head>. An inline script right after
// #root copies the visitor's language into #root before the first paint, but only for an anonymous
// visit to `/` in a browser; main.tsx then hydrates it. Every other address, a signed-in browser,
// the installed web app and the Android app get the empty #root and render as before.
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Window } from 'happy-dom'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = new URL('../dist/', import.meta.url)
const outDir = fileURLToPath(new URL('../node_modules/.tmp/prerender/', import.meta.url))

await build({
  root,
  logLevel: 'warn',
  build: { ssr: 'src/prerender.tsx', outDir, emptyOutDir: true, copyPublicDir: false, rolldownOptions: { output: { entryFileNames: 'prerender.mjs' } } },
})

// The app's modules read the browser at import time (language, theme, storage, media queries).
// A fresh happy-dom window, phone sized, stands in for an anonymous first visit.
const window = new Window({ url: 'https://pomak-web.vercel.app/', width: 390, height: 844 })
const globals = {
  window, document: window.document, navigator: window.navigator, location: window.location,
  localStorage: window.localStorage, sessionStorage: window.sessionStorage, matchMedia: window.matchMedia.bind(window),
  HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
}
for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

const app = await import(pathToFileURL(`${outDir}prerender.mjs`).href)
const templates = []
for (const language of app.LANGUAGES) {
  const html = await app.renderLanding(language)
  if (!html.includes('site-hero') || html.length < 5000) throw new Error(`Prerendered ${language} landing page looks wrong (${html.length} bytes)`)
  if (html.includes('</template>')) throw new Error('Prerendered HTML must not close its template')
  templates.push(`<template id="${app.landingTemplateId(language)}">${html}</template>`)
}
await window.happyDOM.abort()
window.close()

const indexUrl = new URL('index.html', dist)
let index = readFileSync(indexUrl, 'utf8')

// The preload scanner does not look inside <template>, so images the landing page loads eagerly
// would only be found after the inline script runs. Announce them with the document instead (the
// hero photo already is; alternating frames start hidden). Same srcset and sizes as the <img>.
const eager = new Map()
for (const [tag] of templates[0].matchAll(/<img\b[^>]*>/g)) {
  if (/\bloading="lazy"|site-hero-photo|site-exercise-alt/.test(tag)) continue
  const attr = (name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
  const src = attr('src')
  if (!src || eager.has(src)) continue
  const srcset = attr('srcSet')
  const sizes = attr('sizes')
  eager.set(src, `<link rel="preload" as="image" href="${src}"${srcset ? ` imagesrcset="${srcset}"` : ''}${sizes ? ` imagesizes="${sizes}"` : ''} fetchpriority="high" />`)
}
if (eager.size > 4) throw new Error(`Unexpectedly many eager landing images (${eager.size}): mark offscreen ones loading="lazy"`)
index = index.replace('</head>', `  ${[...eager.values()].join('\n    ')}\n  </head>`)

// Each language is its own chunk (src/i18n); start the visitor's one with the entry script.
const manifest = JSON.parse(readFileSync(new URL('.vite/manifest.json', dist), 'utf8'))
const chunks = { 'sr-Latn': manifest['src/i18n/sr.ts']?.file, en: manifest['src/i18n/en.ts']?.file }
if (!chunks['sr-Latn'] || !chunks.en) throw new Error('The build manifest must list both language chunks')
const entryScript = /<script type="module" crossorigin src="[^"]+"><\/script>/
if (!entryScript.test(index)) throw new Error('dist/index.html must load one module entry')
index = index.replace(entryScript, (tag) => `<script>${app.languagePreloadScript({ 'sr-Latn': `/${chunks['sr-Latn']}`, en: `/${chunks.en}` })}</script>\n    ${tag}`)
const anchor = '<div id="root"></div>'
if (index.split(anchor).length !== 2) throw new Error('dist/index.html must contain exactly one empty #root')
// The templates go in <head>: parsed before <body> exists, nothing (not even the page background)
// paints until #root already holds the landing page, so the first paint is the whole hero.
const prerendered = index
  // After the stylesheet: decide whether this visit gets the landing page (see LANDING_DECIDE_SCRIPT).
  .replace('</head>', `  <script>${app.LANDING_DECIDE_SCRIPT}</script>\n    ${templates.join('\n    ')}\n  </head>`)
  .replace(anchor, `${anchor}\n    <script>${app.LANDING_INJECT_SCRIPT}</script>`)
writeFileSync(indexUrl, prerendered)

// The service worker precaches index.html under the revision of the file vite wrote; give it the
// revision of the file that is actually deployed, so installed clients pick up the new page.
const swUrl = new URL('sw.js', dist)
const sw = readFileSync(swUrl, 'utf8')
const entry = /\{url:"index\.html",revision:"[a-f0-9]+"\}/g
if ((sw.match(entry) ?? []).length !== 1) throw new Error('dist/sw.js must precache index.html exactly once')
const revision = createHash('md5').update(prerendered).digest('hex')
writeFileSync(swUrl, sw.replace(entry, `{url:"index.html",revision:"${revision}"}`))

rmSync(outDir, { recursive: true, force: true })
// Only this script needs the manifest; keep it out of the deployed site and the APK.
rmSync(new URL('.vite/', dist), { recursive: true, force: true })
console.log(`Prerendered the landing page (${app.LANGUAGES.join(', ')}) into dist/index.html`)
// The rendered app leaves timers behind (query cache, auth retries); nothing else is pending.
process.exit(0)
