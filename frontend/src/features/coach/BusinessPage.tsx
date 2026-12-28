import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { Button, Card, ChipTabs, FormError, ScreenHeader } from '../../components/ui'
import { getFormatLocale } from '../../lib/format'
import { LEAD_PERIODS, useBusiness, useLeads, type Business, type LeadPeriod } from './deskApi'
import { Payments } from './Payments'
import { planDate } from './plans'
import { formatPrice, type Currency } from './pricing'

const TABS = ['packages', 'payments', 'leads'] as const
type Tab = typeof TABS[number]

/** The coach's own business: packages and services in use, notes of payments, and new clients. */
export function BusinessPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const asked = params.get('odeljak') as Tab | null
  const tab: Tab = asked && TABS.includes(asked) ? asked : 'packages'
  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={t('desk.business.title')} onBack={() => navigate('/trener')} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4">
        <ChipTabs byContent label={t('desk.business.title')} value={tab} onChange={(next) => setParams(next === 'packages' ? {} : { odeljak: next }, { replace: true })}
          items={TABS.map((value) => ({ value, label: t(`desk.business.tabs.${value}`) }))} />
        {tab === 'packages' && <PackagesAndServices />}
        {tab === 'payments' && <><MoneyTotals /><Payments /></>}
        {tab === 'leads' && <LeadsTab />}
      </div>
    </div>
  )
}

type Row = Business['clients'][number]
const endsSoon = (c: Row) => !!(c.package && (c.package.low || c.package.expiring)) || !!c.service?.ending
const hasAny = (c: Row) => !!(c.package || c.next_package || c.service)

function PackagesAndServices() {
  const { t } = useTranslation()
  const business = useBusiness()
  if (!business.data) return <Loading query={business} />
  const rows = business.data.clients
  const groups = [
    ['renewals', rows.filter(endsSoon)],
    ['running', rows.filter((c) => hasAny(c) && !endsSoon(c))],
    ['nothing', rows.filter((c) => !hasAny(c))],
  ] as const
  if (!rows.length) return <Card className="text-center"><p className="text-muted">{t('coach.noClients')}</p></Card>
  return (
    <>
      {groups.filter(([, list]) => list.length).map(([name, list]) => (
        <Card key={name} title={t(`desk.business.${name}`, { count: list.length })}>
          <ul className="flex flex-col divide-y divide-line">
            {list.map((c) => (
              <li key={c.connection_id}>
                <Link to={`/trener/klijenti/${c.client_id}?tab=collaboration`} className="flex min-h-12 items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{c.name}</span>
                    {c.package && (
                      <span className="block text-sm text-muted">
                        {t('desk.business.package', { name: c.package.name, remaining: c.package.remaining, total: c.package.total })}
                        {c.package.expires_on && ` · ${t('desk.business.until', { date: planDate(c.package.expires_on) })}`}
                      </span>
                    )}
                    {c.next_package && (
                      <span className="block text-sm text-muted">
                        {t('desk.business.nextPackage', { name: c.next_package.name, date: planDate(c.next_package.valid_from) })}
                      </span>
                    )}
                    {c.service && (
                      <span className="block text-sm text-muted">
                        {c.service.name}{c.service.ends_on && ` · ${t('desk.business.until', { date: planDate(c.service.ends_on) })}`}
                      </span>
                    )}
                  </span>
                  <span aria-hidden className="text-muted">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  )
}

function MoneyTotals() {
  const { t } = useTranslation()
  const business = useBusiness()
  if (!business.data?.money.length) return null
  return (
    <>
      {business.data.money.map((m) => (
        <dl key={m.currency} className="grid grid-cols-2 gap-2">
          {(['paid_this_month', 'outstanding', 'overdue', 'paid'] as const).map((key) => (
            <div key={key} className="app-card !p-3">
              <dd className="text-xl font-extrabold tabular-nums">{formatPrice(m[key], m.currency as Currency, getFormatLocale())}</dd>
              <dt className="text-xs text-muted">{t(`desk.payments.total.${key}`)}</dt>
            </div>
          ))}
        </dl>
      ))}
    </>
  )
}

function LeadsTab() {
  const { t } = useTranslation()
  const [days, setDays] = useState<LeadPeriod>(30)
  const leads = useLeads(days)
  const data = leads.data
  const waiting = data?.requests.pending ?? 0
  return (
    <>
      <ChipTabs label={t('coachSpace.profileStats.period')} kind="filters" value={String(days)} onChange={(v) => setDays(Number(v) as LeadPeriod)}
        items={LEAD_PERIODS.map((n) => ({ value: String(n), label: t('coachSpace.profileStats.lastDays', { count: n }) }))} />
      {!data ? <Loading query={leads} /> : (
        <>
          <Card title={t('desk.leads.title')}>
            <dl className="flex flex-col divide-y divide-line text-sm">
              {([
                ['views', data.views], ['requests', data.requests.received], ['accepted', data.requests.accepted], ['declined', data.requests.declined],
                ['waiting', waiting], ['started', data.started.total],
              ] as const).map(([key, value]) => (
                <div key={key} className="flex min-h-11 items-center justify-between gap-3"><dt>{t(`desk.leads.${key}`)}</dt><dd className="font-bold tabular-nums">{value}</dd></div>
              ))}
            </dl>
            {data.started.total > 0 && (
              <p className="mt-2 text-sm text-muted">{t('desk.leads.startedFrom', { invitations: data.started.from_invitations, requests: data.started.from_requests })}</p>
            )}
            {waiting > 0 && <Link to="/trener" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark">{t('desk.leads.answer')} ›</Link>}
          </Card>
          <Sources title={t('desk.leads.viewSources')} rows={data.sources} />
          <Sources title={t('desk.leads.requestSources')} rows={data.request_sources} />
          <Card title={t('desk.leads.capacity')}>
            <p className="text-sm">{t('desk.leads.active', { count: data.active_clients })}</p>
            <p className="text-sm text-muted">
              {t(`coachSpace.availability.status_${data.availability.state}`)}
              {data.availability.open_spots != null && ` · ${t('coachSpace.availability.spotsLeft', { count: data.availability.open_spots })}`}
            </p>
            <Link to="/trener/profil" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark">{t('desk.leads.changeAvailability')} ›</Link>
          </Card>
          <p className="text-xs text-muted">{t('coachSpace.profileStats.privacy')}</p>
        </>
      )}
    </>
  )
}

function Sources({ title, rows }: { title: string; rows: { source: string; count: number }[] }) {
  const { t } = useTranslation()
  if (!rows.length) return null
  const total = rows.reduce((sum, r) => sum + r.count, 0)
  return (
    <Card title={title}>
      <ul className="flex flex-col gap-2 text-sm">
        {rows.map((r) => (
          <li key={r.source}>
            <span className="flex justify-between gap-3"><span>{t(`coachSpace.profileStats.source_${r.source}`)}</span><span className="font-semibold tabular-nums">{r.count}</span></span>
            <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((r.count / total) * 100)}%` }} /></span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Loading({ query }: { query: { isError: boolean; refetch: () => unknown } }) {
  const { t } = useTranslation()
  if (!query.isError) return <p className="text-muted">{t('common.loading')}</p>
  return (
    <Card>
      <FormError message={t('errors.loadFailed')} />
      <Button variant="secondary" className="mt-3" onClick={() => void query.refetch()}>{t('common.retry')}</Button>
    </Card>
  )
}
