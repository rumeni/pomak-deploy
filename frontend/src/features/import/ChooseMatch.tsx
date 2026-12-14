import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/ui'
import type { Catalog, Named } from './words'

/** What a written name is: the likeliest ones first, any other by search, or none of them. */
export function ChooseMatch<T extends Named>({ written, options, chosen, list, detail, leaveLabel, onPick, onClose }: {
  written: string
  options: T[]
  chosen: T | null
  list: Catalog<T>
  detail?: (item: T) => string
  leaveLabel: string
  onPick: (item: T | null) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const shown = query.trim() ? list.find(query, 20).map((m) => m.item) : options
  return (
    <BottomSheet label={t('importPlan.whatIs')} kicker={t('importPlan.whatIs')} title={written} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2 pb-2">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('importPlan.search')} aria-label={t('importPlan.search')}
          className="min-h-12 rounded-xl border border-line bg-card px-4 text-base outline-none focus:border-brand" />
        {shown.length === 0 && <p className="py-2 text-center text-sm text-muted">{t(query.trim() ? 'importPlan.nothingFound' : 'importPlan.searchFirst')}</p>}
        {shown.map((item) => (
          <button key={item.id} type="button" aria-pressed={item.id === chosen?.id} onClick={() => onPick(item)}
            className={`flex min-h-12 flex-col justify-center rounded-xl bg-card px-4 py-2 text-left active:bg-brand-soft ${item.id === chosen?.id ? 'ring-2 ring-accent' : 'ring-1 ring-line'}`}>
            <span className="font-semibold">{item.name}</span>
            {detail && <span className="text-xs text-muted">{detail(item)}</span>}
          </button>
        ))}
        <Button variant="ghost" aria-pressed={chosen === null} onClick={() => onPick(null)}>{leaveLabel}</Button>
      </div>
    </BottomSheet>
  )
}
