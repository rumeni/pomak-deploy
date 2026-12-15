import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button, Card, EmptyState, Field, FormError, LoadingScreen, ScreenHeader, selectClass } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { ServiceRow } from './PriceList'
import {
  BILLING_PERIODS, CATEGORIES, asksDuration, asksSessions, categoryDefaults, priceText,
  type BillingPeriod, type CoachService, type ServiceCategory,
} from './pricing'
import { MAX_SERVICES, draftToInput, newDraft, toDraft, type Draft } from './serviceDraft'
import { useDeleteService, useMyServices, useOrderServices, useSaveService, type ServiceInput } from './servicesApi'

/** The coach's price list: order, show or hide, edit and delete services. */
export function CoachServicesPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const services = useMyServices()
  const order = useOrderServices()
  const save = useSaveService()
  const remove = useDeleteService()
  const list = services.data ?? []
  const locale = getFormatLocale()

  const move = (index: number, delta: -1 | 1) => {
    const ids = list.map((s) => s.id)
    const target = index + delta
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    order.mutate(ids)
  }
  const toggle = (service: CoachService) =>
    save.mutate({ id: service.id, isNew: false, body: toInput(service, { visible: !service.visible }) })
  const onDelete = (service: CoachService) => {
    if (window.confirm(t('coachSpace.pricing.deleteConfirm', { name: service.name }))) remove.mutate(service.id)
  }
  const error = order.error ?? save.error ?? remove.error

  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={t('coachSpace.pricing.manageTitle')} onBack={() => navigate('/trener/profil')} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4">
        <p className="text-sm text-muted">{t('coachSpace.pricing.manageIntro')}</p>
        {services.isLoading && <p className="text-muted">{t('common.loading')}</p>}
        {services.isError && !services.data && <FormError message={errorMessage(services.error)} />}
        {services.data && list.length === 0 && (
          <EmptyState title={t('coachSpace.pricing.emptyTitle')} text={t('coachSpace.pricing.emptyText')} />
        )}
        <ul className="flex flex-col gap-2">
          {list.map((service, index) => (
            <li key={service.id} className={`app-card !p-4 ${service.visible ? '' : 'opacity-70'}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold [overflow-wrap:anywhere]">{service.name}</p>
                  {t(`coachSpace.pricing.category_${service.category}`).toLocaleLowerCase() !== service.name.trim().toLocaleLowerCase() && (
                    <p className="text-xs text-muted">{t(`coachSpace.pricing.category_${service.category}`)}</p>
                  )}
                  <p className="mt-1 text-sm font-semibold tabular-nums">{priceText(service, t, locale)}</p>
                  {!service.visible && <p className="mt-1 text-xs font-semibold text-muted">{t('coachSpace.pricing.hiddenBadge')}</p>}
                </div>
                <div className="flex shrink-0 flex-col">
                  <IconButton label={t('coachSpace.pricing.moveUp', { name: service.name })} disabled={index === 0 || order.isPending} onClick={() => move(index, -1)} path="M6 15l6-6 6 6" />
                  <IconButton label={t('coachSpace.pricing.moveDown', { name: service.name })} disabled={index === list.length - 1 || order.isPending} onClick={() => move(index, 1)} path="M6 9l6 6 6-6" />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link to={`/trener/cenovnik/${service.id}`} className="app-button inline-flex min-h-10 items-center justify-center bg-brand-soft px-4 text-sm text-brand-dark">
                  {t('coachSpace.pricing.edit')}
                </Link>
                <button
                  type="button" role="switch" aria-checked={!!service.visible} disabled={save.isPending}
                  onClick={() => toggle(service)}
                  className="flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold disabled:opacity-60"
                >
                  <span className={`relative block h-6 w-10 shrink-0 rounded-full transition-colors ${service.visible ? 'bg-accent' : 'bg-line'}`} aria-hidden>
                    <span className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${service.visible ? 'translate-x-4' : 'translate-x-0'}`} />
                  </span>
                  {t('coachSpace.pricing.visible')}
                </button>
                <Button variant="ghost" size="sm" className="ml-auto text-danger" disabled={remove.isPending} onClick={() => onDelete(service)}>
                  {t('coachSpace.pricing.delete')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <FormError message={error ? errorMessage(error) : null} />
        {list.length < MAX_SERVICES ? (
          <Link to="/trener/cenovnik/nova" className="app-button inline-flex min-h-12 w-full items-center justify-center bg-brand px-5 font-semibold text-white">
            {t('coachSpace.pricing.add')}
          </Link>
        ) : (
          <p className="text-center text-sm text-muted">{t('coachSpace.pricing.limit', { count: MAX_SERVICES })}</p>
        )}
        <p className="text-xs text-muted">{t('coachSpace.pricing.informative')}</p>
      </div>
    </div>
  )
}

function IconButton({ label, path, onClick, disabled }: { label: string; path: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled}
      className="flex size-10 items-center justify-center rounded-full text-muted active:bg-line disabled:opacity-30">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>
    </button>
  )
}

function toInput(service: CoachService, patch: Partial<ServiceInput> = {}): ServiceInput {
  const { id: _id, position: _position, ...rest } = service
  return { ...rest, visible: service.visible ?? true, ...patch }
}

/** Add (/trener/cenovnik/nova) or edit (/trener/cenovnik/:id) one service, with a live preview. */
export function ServiceEditorPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const services = useMyServices()
  if (id && services.isLoading) return <LoadingScreen />
  const existing = id ? services.data?.find((s) => s.id === id) ?? null : null
  if (id && !existing) {
    return (
      <>
        <ScreenHeader title={t('coachSpace.pricing.manageTitle')} onBack={() => history.back()} />
        <p className="p-6 text-center text-muted">{services.error ? errorMessage(services.error) : t('coachSpace.pricing.gone')}</p>
      </>
    )
  }
  return <ServiceEditor key={existing?.id ?? 'new'} existing={existing} />
}

function ServiceEditor({ existing }: { existing: CoachService | null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const save = useSaveService()
  const remove = useDeleteService()
  const [draft, setDraft] = useState<Draft>(() => (existing ? toDraft(existing) : newDraft()))
  const [error, setError] = useState<string | null>(null)
  // The same ID on a retry: a lost response never adds the service twice.
  const newId = useRef(uuid())
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const back = () => navigate('/trener/cenovnik')

  const pickCategory = (category: ServiceCategory) => {
    if (existing) return set({ category })
    // A new service takes the category's usual unit, length and size; the coach can change them.
    const d = categoryDefaults(category)
    set({
      category, billing_period: d.billing_period,
      duration: d.duration_minutes ? String(d.duration_minutes) : '', sessions: d.sessions_count ? String(d.sessions_count) : '',
    })
  }

  const result = draftToInput(draft)
  const preview: CoachService | null = 'input' in result
    ? { ...result.input, id: 'preview', name: result.input.name || t('coachSpace.pricing.namePlaceholder') } : null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if ('error' in result) return setError(t(result.error))
    setError(null)
    save.mutate({ id: existing?.id ?? newId.current, isNew: !existing, body: result.input }, { onSuccess: back })
  }

  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={existing ? t('coachSpace.pricing.editTitle') : t('coachSpace.pricing.newTitle')} onBack={back} />
      <form className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4" onSubmit={submit} noValidate>
        <Card>
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('coachSpace.pricing.category')}</span>
              <select value={draft.category} onChange={(e) => pickCategory(e.target.value as ServiceCategory)} className={selectClass}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{t(`coachSpace.pricing.category_${c}`)}</option>)}
              </select>
            </label>
            <Field label={t('coachSpace.pricing.name')} name="service-name" maxLength={80} value={draft.name}
              placeholder={t('coachSpace.pricing.namePlaceholder')} onChange={(e) => set({ name: e.target.value })} />
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('coachSpace.pricing.description')} ({t('common.optional')})</span>
              <textarea value={draft.description} maxLength={600} rows={3} onChange={(e) => set({ description: e.target.value })}
                placeholder={t('coachSpace.pricing.descriptionPlaceholder')}
                className="app-input w-full rounded-2xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-brand" />
            </label>
          </div>
        </Card>

        <Card title={t('coachSpace.pricing.priceTitle')}>
          <div className="flex flex-col gap-4">
            <Segmented
              label={t('coachSpace.pricing.priceType')}
              value={draft.price_type}
              options={(['fixed', 'from', 'on_request'] as const).map((v) => ({ value: v, label: t(`coachSpace.pricing.type_${v}`) }))}
              onChange={(price_type) => set({ price_type })}
            />
            {draft.price_type !== 'on_request' && (
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <Field label={t('coachSpace.pricing.amount')} name="service-price" inputMode="decimal" value={draft.price}
                  placeholder={draft.currency === 'EUR' ? '49,90' : '2.000'} onChange={(e) => set({ price: e.target.value })} />
                <Segmented label={t('coachSpace.pricing.currency')} value={draft.currency}
                  options={(['RSD', 'EUR'] as const).map((v) => ({ value: v, label: v }))} onChange={(currency) => set({ currency })} />
              </div>
            )}
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('coachSpace.pricing.billing')}</span>
              <select value={draft.billing_period} onChange={(e) => set({ billing_period: e.target.value as BillingPeriod })} className={selectClass}>
                {BILLING_PERIODS.map((b) => <option key={b} value={b}>{t(`coachSpace.pricing.billing_${b}`)}</option>)}
              </select>
            </label>
            {(asksDuration(draft.category, draft.billing_period) || asksSessions(draft.category, draft.billing_period)) && (
              <div className="grid grid-cols-2 gap-3">
                {asksDuration(draft.category, draft.billing_period) && (
                  <Field label={`${t('coachSpace.pricing.duration')} (${t('common.optional')})`} name="service-duration" inputMode="numeric"
                    value={draft.duration} onChange={(e) => set({ duration: e.target.value.replace(/\D/g, '') })} />
                )}
                {asksSessions(draft.category, draft.billing_period) && (
                  <Field label={t('coachSpace.pricing.sessionsCount')} name="service-sessions" inputMode="numeric"
                    value={draft.sessions} onChange={(e) => set({ sessions: e.target.value.replace(/\D/g, '') })} />
                )}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <div className="flex flex-col gap-3">
            <Toggle label={t('coachSpace.pricing.freeConsultation')} text={t('coachSpace.pricing.freeConsultationText')}
              checked={draft.free_consultation} onChange={(free_consultation) => set({ free_consultation })} />
            <Field label={`${t('coachSpace.pricing.introOffer')} (${t('common.optional')})`} name="service-intro" maxLength={60}
              placeholder={t('coachSpace.pricing.introOfferPlaceholder')}
              value={draft.intro_offer} onChange={(e) => set({ intro_offer: e.target.value })} />
            {draft.intro_offer.trim() && (
              <Field label={`${t('coachSpace.pricing.introOfferUntil')} (${t('common.optional')})`} name="service-intro-until" type="date"
                value={draft.intro_offer_until} onChange={(e) => set({ intro_offer_until: e.target.value })} />
            )}
            <p className="text-xs text-muted">{t('coachSpace.pricing.introOfferHint')}</p>
            <Toggle label={t('coachSpace.pricing.visibleOnProfile')} text={t('coachSpace.pricing.visibleOnProfileText')}
              checked={draft.visible} onChange={(visible) => set({ visible })} />
          </div>
        </Card>

        {preview && (
          <Card title={t('coachSpace.pricing.preview')}>
            <ul><ServiceRow service={preview} /></ul>
          </Card>
        )}

        <FormError message={error ?? (save.error ? errorMessage(save.error) : null)} />
        <Button disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        {existing && (
          <Button type="button" variant="ghost" className="text-danger" disabled={remove.isPending} onClick={() => {
            if (window.confirm(t('coachSpace.pricing.deleteConfirm', { name: existing.name }))) remove.mutate(existing.id, { onSuccess: back })
          }}>
            {t('coachSpace.pricing.delete')}
          </Button>
        )}
      </form>
    </div>
  )
}

function Segmented<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (value: V) => void }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
            className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${value === o.value ? 'border-accent bg-brand-soft text-ink' : 'border-line bg-card text-muted'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Toggle({ label, text, checked, onChange }: { label: string; text: ReactNode; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl text-left">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted">{text}</span>
      </span>
      <span className={`relative block h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line'}`} aria-hidden>
        <span className={`absolute left-0.5 top-0.5 size-6 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
      </span>
    </button>
  )
}
