import { useTranslation } from 'react-i18next'

import { Card } from '../../components/ui'
import { formatShortDate, getFormatLocale } from '../../lib/format'
import {
  formatPrice, groupServices, perSessionText, startingCategory, startingText, unitText,
  type CoachService, type PricingSummary, type ServiceGroup,
} from './pricing'

const GROUP_ICON: Record<ServiceGroup, string> = {
  // One session, a stack of sessions, a repeating cycle, a document.
  sessions: 'M6 12h12M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm16 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  packages: 'M4 7h16v12H4zM4 7l2-3h12l2 3M9 11h6',
  recurring: 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15m0 5v-5h5',
  one_time: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
}

function GroupIcon({ group }: { group: ServiceGroup }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-dark" aria-hidden>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={GROUP_ICON[group]} /></svg>
    </span>
  )
}

/** The starting price on a coach's card: "od 2.000 RSD / trening", plus a free consultation. */
export function PriceTag({ pricing, compact = false }: { pricing?: PricingSummary | null; compact?: boolean }) {
  const { t } = useTranslation()
  const text = startingText(pricing, t, getFormatLocale())
  const category = startingCategory(pricing, t)
  if (!text) return null
  return (
    <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${compact ? 'text-xs' : 'text-sm'}`}>
      <span className="min-w-0">
        {category && <span className="text-muted">{category} · </span>}
        <span className="whitespace-nowrap font-bold tabular-nums text-ink">{text}</span>
      </span>
      {pricing?.intro_offer && (
        <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-white">{t('coachSpace.pricing.introOfferBadge')}</span>
      )}
      {pricing?.free_consultation && (
        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-ink">{t('coachSpace.pricing.freeConsultation')}</span>
      )}
    </span>
  )
}

/** A coach's public price list, grouped so sessions, packages and monthly services read differently. */
export function PriceList({ services, selectedId, onSelect }: {
  services: CoachService[]
  selectedId?: string
  onSelect?: (id: string) => void
}) {
  const { t } = useTranslation()
  if (!services.length) return null
  return (
    <Card title={t('coachSpace.pricing.title')}>
      <div className="flex flex-col gap-5">
        {groupServices(services).map(({ group, items }) => (
          <section key={group} aria-labelledby={`prices-${group}`} className="flex flex-col gap-2">
            <h3 id={`prices-${group}`} className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted">
              <GroupIcon group={group} />{t(`coachSpace.pricing.group_${group}`)}
            </h3>
            <ul className="flex flex-col gap-2">
              {items.map((service) => <ServiceRow key={service.id} service={service} selected={selectedId === service.id} onSelect={onSelect ? () => onSelect(service.id) : undefined} />)}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted">{t('coachSpace.pricing.informative')}</p>
    </Card>
  )
}

export function ServiceRow({ service, selected = false, onSelect }: {
  service: CoachService
  selected?: boolean
  onSelect?: () => void
}) {
  const { t } = useTranslation()
  const locale = getFormatLocale()
  const priced = service.price_type !== 'on_request' && service.price !== null
  const category = t(`coachSpace.pricing.category_${service.category}`)
  const details = [
    service.sessions_count ? t('coachSpace.pricing.sessions', { count: service.sessions_count }) : null,
    service.duration_minutes ? t('coachSpace.pricing.minutes', { count: service.duration_minutes }) : null,
    perSessionText(service, t, locale),
  ].filter(Boolean)
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">{service.name}</p>
          {/* The kind only when the name does not already say it ("Online coaching / Online coaching"). */}
          {category.toLocaleLowerCase() !== service.name.trim().toLocaleLowerCase() && <p className="text-xs text-muted">{category}</p>}
        </div>
        <div className="shrink-0 text-right">
          {priced ? (
            <>
              {service.price_type === 'from' && <span className="block text-xs text-muted">{t('coachSpace.pricing.fromShort')}</span>}
              <span className="block text-lg font-extrabold leading-tight tabular-nums">{formatPrice(service.price!, service.currency, locale)}</span>
              <span className="block text-xs text-muted">{unitText(service.billing_period, t)}</span>
            </>
          ) : (
            <span className="block text-sm font-bold">{t('coachSpace.pricing.onRequest')}</span>
          )}
        </div>
      </div>
      {details.length > 0 && <p className="mt-1 text-sm text-muted">{details.join(' · ')}</p>}
      {service.description && <p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{service.description}</p>}
      {(service.free_consultation || service.intro_offer) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {service.intro_offer && <IntroOffer text={service.intro_offer} until={service.intro_offer_until ?? null} />}
          {service.free_consultation && (
            <p className="inline-flex rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-semibold">{t('coachSpace.pricing.freeConsultation')}</p>
          )}
        </div>
      )}
    </>
  )
  return (
    <li className={`rounded-2xl border bg-surface ${selected && onSelect ? 'border-brand ring-1 ring-brand' : 'border-line'}`}>
      {onSelect ? (
        <button type="button" aria-pressed={selected} onClick={onSelect}
          className="block w-full rounded-2xl p-3 text-left focus-visible:outline focus-visible:outline-brand">
          <span className="mb-2 flex items-center gap-2 text-xs font-semibold">
            <span aria-hidden className={`flex size-5 items-center justify-center rounded-full border ${selected ? 'border-brand bg-brand text-white' : 'border-line text-muted'}`}>{selected ? '✓' : ''}</span>
            {t(selected ? 'coachSpace.profileTabs.selectedService' : 'coachSpace.profileTabs.selectService')}
          </span>
          {content}
        </button>
      ) : <div className="p-3">{content}</div>}
    </li>
  )
}

/** The coach's introductory offer, with its last day when it has one. */
function IntroOffer({ text, until }: { text: string; until: string | null }) {
  const { t } = useTranslation()
  return (
    <p className="inline-flex flex-wrap items-baseline gap-x-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-white [overflow-wrap:anywhere]">
      <span>{text}</span>
      {until && <span className="font-normal opacity-90">{t('coachSpace.pricing.introOfferUntilShort', { date: formatShortDate(until) })}</span>}
    </p>
  )
}
