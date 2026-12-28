import { useTranslation } from 'react-i18next'

import { formatDecimal, fromISODate, getFormatLocale } from '../../../lib/format'
import type { CardFacts, MessageKind } from './model'

/** How a message is named where only one line of it is shown (a quote, the list, a pin). */
export function usePreview() {
  const { t } = useTranslation()
  return (kind: MessageKind, text: string): string => {
    switch (kind) {
      case 'deleted': return t('chat.deleted')
      case 'voice': return t('chat.kinds.voice')
      case 'video': return t('chat.kinds.video')
      case 'image': return text || t('chat.kinds.image')
      default: return text || t(`chat.kinds.${kind}`)
    }
  }
}

const short = (date: Date) => date.toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'short' })
const grams = (value: string | null | undefined) => (value == null ? '?' : formatDecimal(Number(value)))

/** A card's words in the reader's language: what kind of thing, which one, and a line about it. */
export function useCardText() {
  const { t, i18n } = useTranslation()
  const own = (item: { name?: string; name_en?: string }) => (i18n.language === 'en' && item.name_en ? item.name_en : item.name ?? '')
  return (card: CardFacts): { label: string; title: string; detail: string; lines: string[] } => {
    const label = t(`chat.cards.${card.type}`)
    const day = card.date ? (card.date.includes('T') ? new Date(card.date) : fromISODate(card.date)) : null
    const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ')
    const lines: string[] = []
    let title = own(card)
    let detail = ''
    switch (card.type) {
      case 'exercise': detail = card.muscle ? t(`muscle.${card.muscle}`) : ''; break
      case 'workout':
        detail = join(day && short(day), !!card.minutes && t('chat.cards.minutes', { count: card.minutes }), t('chat.cards.exercises', { count: card.exercises ?? 0 }))
        break
      case 'program': detail = join(day && t('chat.cards.from', { date: short(day) }), t('chat.cards.weeks', { count: card.weeks ?? 1 })); break
      case 'nutrition_plan':
        title = t('chat.cards.nutritionPlanTitle')
        detail = day ? t('chat.cards.changed', { date: short(day) }) : ''
        break
      case 'meal':
        if (!title && card.meal) title = t(`diary.meal_${card.meal}`)
        detail = join(day && short(day), card.kcal && `${card.kcal} kcal`)
        lines.push(...(card.items ?? []).map((item) => `${own(item)}${item.grams ? ` · ${formatDecimal(Number(item.grams))} g` : ''}`))
        if (card.more) lines.push(t('chat.cards.moreItems', { count: card.more }))
        break
      case 'food':
        detail = join(t('chat.cards.per100', { kcal: grams(card.kcal) }), t('chat.cards.macros', { p: grams(card.protein_g), c: grams(card.carbs_g), f: grams(card.fat_g) }))
        break
      case 'booking':
        detail = day ? day.toLocaleString(getFormatLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
        break
      case 'week':
        if (day) title = `${short(day)} – ${short(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 6))}`
        detail = t('chat.cards.weekDetail')
        break
      case 'measurement':
        title = t(`progress.kind_${card.measure}`)
        detail = join(card.value && `${formatDecimal(Number(card.value))} ${card.unit}`, day && short(day))
        break
      case 'photo':
        title = t('chat.cards.photoTitle')
        detail = join(card.pose && t(`photos.pose_${card.pose}`), day && short(day))
        break
    }
    return { label, title, detail, lines }
  }
}
