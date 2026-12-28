import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, FormError, selectClass } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { priceText, type CoachService, type BillingPeriod, type Currency } from './pricing'

type Agreement = {
  id: string; replaces: string | null; name: string; price: string | null; currency: Currency; billing_period: BillingPeriod
  sessions_count: number | null; can_renew: boolean
  status: 'requested' | 'offered' | 'active' | 'declined' | 'ended'
  renewal_offered: boolean; auto_renew: boolean; starts_on: string | null; ends_on: string | null; next_renewal: string | null
}
type Data = { agreements: Agreement[]; catalog: CoachService[] }
type Change = { id: string; action: 'offer' | 'accept' | 'decline' | 'stop_renewal' | 'end'; price?: string; auto_renew?: boolean }

export function ServiceAgreements({ connectionId, coach = false }: { connectionId: string; coach?: boolean }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const key = ['service-agreements', connectionId, coach]
  const url = `/coach/connections/${connectionId}/services/`
  const page = useQuery({ queryKey: key, queryFn: async () => (await api.get<Data>(url)).data, gcTime: 0, refetchOnMount: 'always' })
  const [service, setService] = useState('')
  const [replace, setReplace] = useState('')
  const [history, setHistory] = useState(false)
  const change = useMutation({
    mutationFn: async (body: Change | { service_id: string; replaces?: string }): Promise<void> => {
      if ('id' in body) await api.post(`${url}${body.id}/`, { action: body.action, price: body.price, auto_renew: body.auto_renew })
      else await api.post(url, body)
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['service-agreements', connectionId] }); void qc.invalidateQueries({ queryKey: ['coach-board'] }); setService(''); setReplace('') },
  })
  const label = (k: string) => t(`coachSpace.agreements.${k}`)
  const data = page.isError ? undefined : page.data
  const active = data?.agreements.filter(a => a.status === 'active') ?? []
  const pending = data?.agreements.filter(a => a.status === 'offered' || a.status === 'requested') ?? []
  const archived = data?.agreements.filter(a => a.status === 'ended' || a.status === 'declined') ?? []
  const perform = (body: Change) => change.mutate(body)
  const replacementTarget = active.find(a => a.id === replace)
  return <Card title={label('title')}>
    <p className="mb-3 text-xs text-muted">{label('hint')}</p>
    {page.isLoading && <p className="text-sm text-muted">{t('common.loading')}</p>}
    {page.isError && <><FormError message={errorMessage(page.error)} /><Button variant="secondary" onClick={() => void page.refetch()}>{t('common.retry')}</Button></>}
    {data && <>
      {!active.length && !pending.length && <p className="text-sm text-muted">{label('empty')}</p>}
      <div className="flex flex-col gap-2">
        {[...active, ...pending, ...(history ? archived : [])].map(row => <AgreementRow key={row.id} row={row} replacement={data.agreements.find(a => a.id === row.replaces)} coach={coach} busy={change.isPending} onAction={perform} onReplace={() => setReplace(row.id)} />)}
      </div>
      {!coach && data.catalog.length > 0 && <form className="mt-4 flex flex-col gap-2" onSubmit={e => {
        e.preventDefault()
        if (service && !change.isPending && (!replace || replacementTarget)) change.mutate({ service_id: service, ...(replace ? { replaces: replace } : {}) })
      }}>
        <p className="font-semibold">{label(replace ? 'replace' : 'add')}</p>
        {replace && <>
          <ReplacementNotice replacement={replacementTarget} />
          <Button type="button" variant="ghost" size="sm" onClick={() => setReplace('')}>{t('common.back')}</Button>
        </>}
        <select className={selectClass} value={service} onChange={e => setService(e.target.value)} aria-label={label('choose')}>
          <option value="">{label('choose')}</option>
          {data.catalog.map(s => <option key={s.id} value={s.id}>{s.name} · {priceText(s, t, getFormatLocale())}</option>)}
        </select>
        <Button disabled={!service || change.isPending || (!!replace && !replacementTarget)}>{label('request')}</Button>
      </form>}
      {archived.length > 0 && <Button variant="ghost" className="mt-2" onClick={() => setHistory(v => !v)}>{label(history ? 'hideHistory' : 'history')}</Button>}
    </>}
    <FormError message={change.error ? errorMessage(change.error) : null} />
  </Card>
}

function ReplacementNotice({ replacement }: { replacement?: Agreement }) {
  const { t } = useTranslation()
  return <div className="rounded-xl border border-line bg-card p-2 text-sm">
    <p className="font-semibold">{t('coachSpace.agreements.replacesLabel')}</p>
    {replacement ? <>
      <p className="[overflow-wrap:anywhere]">{replacement.name}</p>
      {replacement.price !== null && <p>{priceText({ price: replacement.price, price_type: 'fixed', currency: replacement.currency, billing_period: replacement.billing_period }, t, getFormatLocale())}</p>}
      {replacement.starts_on && <p className="text-xs text-muted">{t('coachSpace.agreements.started')}: {replacement.starts_on}</p>}
    </> : <p>{t('coachSpace.agreements.replacementUnavailable')}</p>}
    <p className="mt-1 text-xs text-muted">{t('coachSpace.agreements.replacementHint')}</p>
  </div>
}

function AgreementRow({ row, replacement, coach, busy, onAction, onReplace }: { row: Agreement; replacement?: Agreement; coach: boolean; busy: boolean; onAction: (body: Change) => void; onReplace: () => void }) {
  const { t } = useTranslation()
  const [price, setPrice] = useState('')
  const [renew, setRenew] = useState(false)
  const label = (k: string) => t(`coachSpace.agreements.${k}`)
  const recurring = row.can_renew
  const pending = row.status === 'requested' || row.status === 'offered'
  const unavailableReplacement = !!row.replaces && replacement?.status !== 'active'
  const send = (action: Change['action'], extra: Partial<Change> = {}) => onAction({ id: row.id, action, ...extra })
  return <section className="rounded-xl border border-line bg-surface p-3">
    <p className="font-semibold">{row.name}</p>
    <p className="text-xs text-muted">{label(row.status)}</p>
    {row.sessions_count !== null && <p className="text-sm">{t('coachSpace.pricing.sessions', { count: row.sessions_count })}</p>}
    {row.price !== null && <p className="font-bold">{priceText({ price: row.price, price_type: 'fixed', currency: row.currency, billing_period: row.billing_period }, t, getFormatLocale())}</p>}
    {row.next_renewal && <p className="text-sm">{label('nextRenewal')}: {row.next_renewal}</p>}
    {row.ends_on && <p className="text-sm">{label('ends')}: {row.ends_on}</p>}
    {pending && (row.replaces ? <div className="mt-2"><ReplacementNotice replacement={replacement} />
      {unavailableReplacement && replacement && <p className="mt-1 text-xs text-muted">{label('replacementUnavailable')}</p>}
    </div> : <p className="mt-2 text-xs text-muted">{label('additionalHint')}</p>)}
    {row.status === 'requested' && coach && <form className="mt-2 flex flex-col gap-2" onSubmit={e => { e.preventDefault(); send('offer', { price, auto_renew: recurring && renew }) }}>
      <label className="text-sm">{label('exactPrice')} ({row.currency})<input type="number" min="0.01" max="10000000" step="0.01" required value={price} onChange={e => setPrice(e.target.value)} className="app-input mt-1 w-full rounded-xl border border-line bg-card p-2" /></label>
      {recurring && <label className="flex gap-2 text-sm"><input type="checkbox" checked={renew} onChange={e => setRenew(e.target.checked)} />{label('offerRenewal')}</label>}
      <Button disabled={busy || !price || unavailableReplacement}>{label('offer')}</Button>
    </form>}
    {row.status === 'offered' && !coach && <div className="mt-2 flex flex-col gap-2">
      {row.renewal_offered && <label className="flex gap-2 text-sm"><input type="checkbox" checked={renew} onChange={e => setRenew(e.target.checked)} />{label('agreeRenewal')}</label>}
      <Button disabled={busy || unavailableReplacement} onClick={() => send('accept', { auto_renew: row.renewal_offered && renew })}>{label(row.replaces ? 'acceptReplacement' : 'accept')}</Button>
    </div>}
    {(row.status === 'requested' || row.status === 'offered') && <Button variant="ghost" size="sm" disabled={busy} onClick={() => send('decline')}>{label('decline')}</Button>}
    {row.status === 'active' && <div className="mt-2 flex flex-wrap gap-1">
      {!coach && <Button variant="secondary" size="sm" disabled={busy} onClick={onReplace}>{label('replace')}</Button>}
      {row.auto_renew && <Button variant="secondary" size="sm" disabled={busy} onClick={() => send('stop_renewal')}>{label('stopRenewal')}</Button>}
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => { if (window.confirm(label('endConfirm'))) send('end') }}>{label('end')}</Button>
    </div>}
  </section>
}
