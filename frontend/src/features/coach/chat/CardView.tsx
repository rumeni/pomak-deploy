import type { ReactNode } from 'react'

import { Icon } from './icons'
import type { CardFacts } from './model'
import { useCardText } from './words'

/** A card as it looks in a message, in the picker and above the message being written. */
export function CardView({ card, picture, action, compact = false, plain = false }: { card: CardFacts; picture?: ReactNode; action?: ReactNode; compact?: boolean; /** Without the kind's name, where everything is of one kind. */ plain?: boolean }) {
  const text = useCardText()(card)
  return (
    <span className="block w-full text-left">
      {picture}
      <span className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand text-white"><Icon name={card.type} /></span>
        <span className="min-w-0 flex-1">
          {!plain && <span className="block text-xs font-semibold text-muted">{text.label}</span>}
          <span className="line-clamp-2 break-words font-semibold leading-snug">{text.title}</span>
          {text.detail && <span className="block text-xs text-muted">{text.detail}</span>}
        </span>
        {action}
      </span>
      {!compact && text.lines.length > 0 && (
        <span className="mt-2 block border-t border-line pt-2 text-sm">
          {text.lines.map((line, i) => <span key={i} className="block break-words">{line}</span>)}
        </span>
      )}
    </span>
  )
}
