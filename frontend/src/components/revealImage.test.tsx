import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RevealImage } from './RevealImage'

describe('RevealImage', () => {
  it('reserves the given size and shows a fallback until the picture loads', () => {
    const html = renderToStaticMarkup(<RevealImage src="/picture.webp" alt="Exercise" className="size-14" fallback="Loading" loading="lazy" />)
    expect(html).toContain('size-14')
    expect(html).toContain('Loading')
    expect(html).toContain('opacity-0')
    expect(html).toContain('motion-safe:blur-sm')
    expect(html).toContain('motion-safe:transition-[opacity,filter]')
    expect(html).toContain('alt="Exercise"')
    expect(html).toContain('loading="lazy"')
  })
})
