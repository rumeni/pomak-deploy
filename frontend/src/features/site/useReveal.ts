import { useEffect, type RefObject } from 'react'

/** Pieces of a page that rise into place the first time they scroll into view. */
const REVEAL = [
  '.site-section .site-h2',
  '.site-section .site-lead',
  '.site-exercise',
  '.site-photo-card',
  '.site-path',
  '.site-steps > li',
  '.site-feature-list > li',
  '.site-offline > *',
  '.site-platforms',
  '.site-qr',
  '.site-faq > details',
  '.site-band .site-wrap > *',
  '.site-coach-art',
].join(', ')

/**
 * Reveals page pieces as they scroll into view, siblings one after another (a plain fade with
 * reduced motion). Nothing is hidden until the observer exists, so without it the page shows as is.
 */
export function useReveal(root: RefObject<HTMLElement | null>, key: string) {
  useEffect(() => {
    const host = root.current
    if (!host || typeof IntersectionObserver === 'undefined') return
    const items = [...host.querySelectorAll<HTMLElement>(REVEAL)]
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('is-revealed')
        observer.unobserve(entry.target)
      }
    }, { rootMargin: '0px 0px -8% 0px' })
    for (const item of items) {
      const siblings = item.parentElement ? [...item.parentElement.children].filter((el) => items.includes(el as HTMLElement)) : [item]
      item.style.setProperty('--reveal-delay', `${Math.min(siblings.indexOf(item), 5) * 90}ms`)
      item.classList.add('site-reveal')
      observer.observe(item)
    }
    return () => {
      observer.disconnect()
      for (const item of items) item.classList.remove('site-reveal', 'is-revealed')
    }
  }, [root, key])
}
