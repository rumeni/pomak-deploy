import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { formatDecimal, parseDecimal } from '../../lib/format'
import type { FoodPortion } from './api'

/** Portions or direct grams. Multi-portion quantities retain exact grams, not a false single-portion label. */
export function AmountPicker({
  value,
  portions,
  onChange,
}: {
  value: string
  portions: FoodPortion[]
  onChange: (grams: string, portionName: string) => void
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string | null>(() => portions.find(p => Number(p.grams) === parseDecimal(value) && Number(p.grams) !== 100)?.name ?? null)
  const portion = portions.find(p => p.name === selected && Number(p.grams) > 0)
  const amount = parseDecimal(value)
  const unit = portion ? Number(portion.grams) : 1
  const adjust = (direction: number) => {
    const delta = portion ? unit * 0.5 : 10
    const next = Math.min(5000, Math.max(0.1, (amount ?? (portion ? unit : 100)) + direction * delta))
    onChange(formatDecimal(next), portion && next === unit ? portion.name : '')
  }
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="amount" className="text-sm font-medium">{t('nutrition.amount')}</label>
      {portion && amount !== null && <p className="text-sm text-muted">{formatDecimal(amount / unit)} × {portion.name} · {formatDecimal(amount)} g</p>}
      <div className="flex items-center gap-2">
        <button type="button" aria-label={t('nutrition.amountDecrease')} disabled={amount !== null && amount <= 0.1} onClick={() => adjust(-1)} className="size-12 shrink-0 rounded-xl bg-card text-xl font-semibold ring-1 ring-line disabled:opacity-50">−</button>
        <input id="amount" value={value} onChange={(e) => { setSelected(null); onChange(e.target.value, '') }} inputMode="decimal" className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-card px-4 text-center text-lg tabular-nums outline-none focus:border-brand" />
        <span className="text-sm text-muted">g</span>
        <button type="button" aria-label={t('nutrition.amountIncrease')} disabled={amount !== null && amount >= 5000} onClick={() => adjust(1)} className="size-12 shrink-0 rounded-xl bg-card text-xl font-semibold ring-1 ring-line disabled:opacity-50">+</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip label="100 g" onClick={() => { setSelected(null); onChange('100', '') }} />
        {portions.map(p => <Chip key={p.name} label={`${p.name} · ${formatDecimal(Number(p.grams))} g`} onClick={() => { setSelected(p.name); onChange(formatDecimal(Number(p.grams)), p.name) }} />)}
      </div>
    </div>
  )
}

function Chip({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="min-h-10 rounded-full bg-card px-4 text-sm font-medium ring-1 ring-line active:bg-brand-soft">{label}</button>
}
