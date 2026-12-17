import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { MacroBar, Sparkline } from './Viz'

describe('MacroBar', () => {
  it('shows a real zero against the goal with its progress bar', () => {
    const html = renderToStaticMarkup(<MacroBar label="Proteini" value={0} target={150} color="red" />)
    expect(html).toContain('0<span class="font-normal text-muted">/150 g</span>')
    expect(html).toContain('width:0%')
  })

  it('marks a subtotal with unknown foods as incomplete and draws no progress', () => {
    const html = renderToStaticMarkup(<MacroBar label="Proteini" value={0} target={150} color="red" incomplete="1 bez podatka" />)
    expect(html).toContain('0+')
    expect(html).toContain('1 bez podatka')
    expect(html).not.toContain('width:')
  })
})

describe('Sparkline', () => {
  it('scales to its container instead of keeping a fixed pixel width', () => {
    const html = renderToStaticMarkup(<Sparkline values={[80, 79, 78.5]} width={140} height={44} />)
    expect(html).toContain('viewBox="0 0 140 44"')
    expect(html).toContain('max-width:100%')
  })
})
