import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, selectClass } from '../../components/ui'
import { NO_ADVANCED, type AdvancedFilters } from './filterModel'
import { BILLING_PERIODS, CATEGORIES, parsePriceInput, type BillingPeriod, type Currency, type ServiceCategory } from './pricing'

export function DirectoryFilterSheet({ value, onApply, onClose }: { value: AdvancedFilters; onApply: (next: AdvancedFilters) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(value)
  const set = (patch: Partial<AdvancedFilters>) => setDraft((d) => ({ ...d, ...patch }))
  const dialog = useRef<HTMLDivElement>(null)
  const kinds = (draft.service ?? '').split(',').filter(Boolean) as ServiceCategory[]
  const toggleKind = (kind: ServiceCategory) => {
    const next = kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]
    set({ service: CATEGORIES.filter((c) => next.includes(c)).join(',') })
  }
  const badAmount = (text?: string) => !!text?.trim() && parsePriceInput(text) === null
  const low = parsePriceInput(draft.price_min ?? ''), high = parsePriceInput(draft.price_max ?? '')
  const rangeError = badAmount(draft.price_min) || badAmount(draft.price_max) ? 'coachSpace.filters.amountError'
    : low !== null && high !== null && Number(low) > Number(high) ? 'coachSpace.filters.rangeError' : null

  useEffect(() => {
    dialog.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="filters-title" tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="pb-safe flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-3xl bg-surface shadow-2xl outline-none sm:rounded-3xl">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 id="filters-title" className="text-lg font-bold">{t('coachSpace.filters.title')}</h2>
          <button type="button" aria-label={t('coachSpace.discovery.close')} onClick={onClose} className="grid size-11 place-items-center rounded-full bg-card text-xl">×</button>
        </div>
        <div className="flex flex-col gap-5 overflow-y-auto px-4 py-4">
          <Section title={t('coachSpace.filters.kind')}>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((kind) => (
                <button key={kind} type="button" aria-pressed={kinds.includes(kind)} onClick={() => toggleKind(kind)}
                  className={`min-h-10 rounded-full border px-3.5 text-sm font-semibold ${kinds.includes(kind) ? 'border-accent bg-brand-soft text-ink' : 'border-line bg-card text-muted'}`}>
                  {t(`coachSpace.pricing.category_${kind}`)}
                </button>
              ))}
            </div>
          </Section>

          <Section title={t('coachSpace.filters.price')} hint={t('coachSpace.filters.priceHint')}>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('coachSpace.filters.priceUnit')}</span>
              <select value={draft.price_unit ?? ''} className={selectClass}
                onChange={(e) => set({ price_unit: e.target.value as BillingPeriod | '', ...(e.target.value ? {} : { price_min: '', price_max: '', priceSort: '' }) })}>
                <option value="">{t('coachSpace.filters.anyPrice')}</option>
                {BILLING_PERIODS.map((b) => <option key={b} value={b}>{t(`coachSpace.pricing.billing_${b}`)}</option>)}
              </select>
            </label>
            {draft.price_unit && (
              <div className="mt-3 flex flex-col gap-3">
                <div className="flex gap-1.5" role="group" aria-label={t('coachSpace.pricing.currency')}>
                  {(['RSD', 'EUR'] as Currency[]).map((c) => (
                    <button key={c} type="button" aria-pressed={draft.currency === c} onClick={() => set({ currency: c })}
                      className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${draft.currency === c ? 'border-accent bg-brand-soft text-ink' : 'border-line bg-card text-muted'}`}>{c}</button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <AmountField label={t('coachSpace.filters.min')} value={draft.price_min ?? ''} onChange={(price_min) => set({ price_min })} />
                  <AmountField label={t('coachSpace.filters.max')} value={draft.price_max ?? ''} onChange={(price_max) => set({ price_max })} />
                </div>
                {rangeError && <p role="alert" className="text-sm text-danger">{t(rangeError)}</p>}
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">{t('coachSpace.filters.priceSort')}</span>
                  <select value={draft.priceSort} className={selectClass} onChange={(e) => set({ priceSort: e.target.value as AdvancedFilters['priceSort'] })}>
                    <option value="">{t('coachSpace.filters.priceSortNone')}</option>
                    <option value="price_asc">{t('coachSpace.filters.priceSortAsc')}</option>
                    <option value="price_desc">{t('coachSpace.filters.priceSortDesc')}</option>
                  </select>
                </label>
              </div>
            )}
          </Section>

          <Section title={t('coachSpace.filters.more')}>
            <div className="flex flex-col">
              <Check label={t('coachSpace.filters.freeConsultation')} checked={!!draft.free_consultation} onChange={(v) => set({ free_consultation: v ? '1' : '' })} />
              <Check label={t('coachSpace.filters.accepting')} checked={!!draft.accepting} onChange={(v) => set({ accepting: v ? '1' : '' })} />
              <Check label={t('coachSpace.filters.favorites')} checked={!!draft.favorites} onChange={(v) => set({ favorites: v ? '1' : '' })} />
            </div>
          </Section>
        </div>
        <div className="flex gap-2 border-t border-line px-4 py-3">
          <Button type="button" variant="ghost" className="flex-1" onClick={() => setDraft(NO_ADVANCED)}>{t('coachSpace.filters.reset')}</Button>
          <Button type="button" className="flex-[2]" disabled={!!rangeError} onClick={() => onApply(draft)}>{t('coachSpace.filters.apply')}</Button>
        </div>
      </div>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-bold uppercase tracking-wide text-muted">{title}</h3>
      {hint && <p className="-mt-1 text-xs text-muted">{hint}</p>}
      {children}
    </section>
  )
}

function AmountField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} maxLength={14}
        className="app-input min-h-12 w-full rounded-2xl border border-line bg-card px-4 text-base outline-none focus:border-brand" />
    </label>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex min-h-12 w-full items-center justify-between gap-3 text-left font-semibold">
      {label}
      <span className={`relative block h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line'}`} aria-hidden>
        <span className={`absolute left-0.5 top-0.5 size-6 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
      </span>
    </button>
  )
}
