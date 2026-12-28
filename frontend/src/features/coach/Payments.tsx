import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, Card, Field, FormError, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatDecimal, getFormatLocale, parseDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { useCoachDashboard } from './api'
import { useDeletePayment, usePayments, useSavePayment, type Payment } from './deskApi'
import { planDate } from './plans'
import { formatPrice, type Currency } from './pricing'

const CURRENCIES = ['RSD', 'EUR'] as const
const money = (value: string, currency: string) => formatPrice(value, currency as Currency, getFormatLocale())

/**
 * The coach's own notes of what was agreed and paid outside the app. Nothing is charged here and
 * only the coach sees them. With `connectionId`: one client's.
 */
export function Payments({ connectionId }: { connectionId?: string }) {
  const { t } = useTranslation()
  const payments = usePayments()
  const [open, setOpen] = useState<Payment | 'new' | null>(null)
  const rows = (payments.data ?? []).filter((p) => !connectionId || p.connection_id === connectionId)
  return (
    <Card title={t('desk.payments.title')}>
      <p className="mb-3 text-sm text-muted">{t('desk.payments.hint')}</p>
      {payments.isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {payments.isError && !payments.data && (
        <>
          <FormError message={t('errors.loadFailed')} />
          <Button variant="secondary" className="mt-2" onClick={() => void payments.refetch()}>{t('common.retry')}</Button>
        </>
      )}
      {payments.data && rows.length === 0 && <p className="text-sm text-muted">{t('desk.payments.none')}</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((p) => (
          <li key={p.id} className="flex items-start gap-3 rounded-xl border border-line px-3 py-2">
            <div className="min-w-0 flex-1">
              {!connectionId && (p.ended
                ? <span className="block text-sm font-semibold">{p.client.name} <span className="font-normal text-muted">({t('desk.payments.former')})</span></span>
                : <Link to={`/trener/klijenti/${p.client.id}?tab=collaboration`} className="block text-sm font-semibold underline">{p.client.name}</Link>)}
              <p className="break-words text-sm">{p.description}</p>
              <p className="text-sm tabular-nums">
                {p.status === 'partial' ? t('desk.payments.partOf', { paid: money(p.paid, p.currency), amount: money(p.amount, p.currency) }) : money(p.amount, p.currency)}
                {' · '}<span className={p.overdue ? 'font-semibold text-danger' : 'text-muted'}>{t(p.overdue ? 'desk.payments.overdue' : `desk.payments.status.${p.status}`)}</span>
              </p>
              <p className="text-xs text-muted">
                {[
                  p.period_from && (p.period_to ? `${planDate(p.period_from)} – ${planDate(p.period_to)}` : t('desk.payments.fromDate', { date: planDate(p.period_from) })),
                  p.due_on && p.status !== 'paid' && t('desk.payments.due', { date: planDate(p.due_on) }),
                  p.paid_on && t('desk.payments.paidOn', { date: planDate(p.paid_on) }),
                ].filter(Boolean).join(' · ')}
              </p>
              {p.note && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{p.note}</p>}
            </div>
            <Button size="sm" variant="ghost" className="shrink-0" onClick={() => setOpen(p)}>{t('desk.payments.edit')}</Button>
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="mt-3 w-full" disabled={!payments.data} onClick={() => setOpen('new')}>{t('desk.payments.add')}</Button>
      {open && <PaymentSheet payment={open === 'new' ? null : open} connectionId={connectionId} onClose={() => setOpen(null)} />}
    </Card>
  )
}

function PaymentSheet({ payment, connectionId, onClose }: { payment: Payment | null; connectionId?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const dashboard = useCoachDashboard()
  const save = useSavePayment()
  const remove = useDeletePayment()
  const clients = dashboard.data?.role === 'coach' ? dashboard.data.clients : []
  const [newId] = useState(() => uuid())
  const [form, setForm] = useState(() => ({
    connection_id: payment?.connection_id ?? connectionId ?? '', description: payment?.description ?? '',
    amount: payment ? formatDecimal(Number(payment.amount)) : '', paid: payment ? formatDecimal(Number(payment.paid)) : '0', currency: payment?.currency ?? 'RSD',
    period_from: payment?.period_from ?? '', period_to: payment?.period_to ?? '', due_on: payment?.due_on ?? '', paid_on: payment?.paid_on ?? '', note: payment?.note ?? '',
  }))
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }))
  const [dated, setDated] = useState(false)
  // A larger paid part is a new instalment, received today unless the coach says otherwise.
  const setPaid = (value: string) => setForm((f) => {
    const more = (parseDecimal(value || '0') ?? 0) > Number(payment?.paid ?? 0)
    return { ...f, paid: value, paid_on: dated ? f.paid_on : more ? toISODate(new Date()) : payment?.paid_on ?? '' }
  })
  const amount = parseDecimal(form.amount)
  const paid = parseDecimal(form.paid || '0')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (amount === null || paid === null || !form.connection_id) return
    save.mutate({
      id: payment?.id ?? newId, isNew: !payment, connection_id: form.connection_id, description: form.description.trim(), amount: String(amount), paid: String(paid),
      currency: form.currency, period_from: form.period_from || null, period_to: form.period_to || null, due_on: form.due_on || null,
      paid_on: paid > 0 ? form.paid_on || toISODate(new Date()) : null, note: form.note.trim(),
    }, { onSuccess: onClose })
  }
  const title = t(payment ? 'desk.payments.editTitle' : 'desk.payments.add')
  const error = save.error ?? remove.error
  return (
    <BottomSheet label={title} title={title} kicker={payment?.client.name} onClose={onClose}>
      <form className="mt-3 flex flex-col gap-3" onSubmit={submit} noValidate>
        {!payment && !connectionId && (
          <SelectField label={t('desk.payments.client')} name="payment-client" value={form.connection_id} onChange={set('connection_id')}>
            <option value="">{t('desk.payments.chooseClient')}</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.client.name}</option>)}
          </SelectField>
        )}
        <Field label={t('desk.payments.description')} name="payment-description" maxLength={120} placeholder={t('desk.payments.descriptionExample')} value={form.description} onChange={set('description')} />
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('desk.payments.amount')} name="payment-amount" inputMode="decimal" value={form.amount} onChange={set('amount')} />
          <SelectField label={t('desk.payments.currency')} name="payment-currency" value={form.currency} onChange={set('currency')}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </SelectField>
          <Field label={t('desk.payments.paid')} name="payment-paid" inputMode="decimal" value={form.paid} onChange={(e) => setPaid(e.target.value)} />
          <Field label={t('desk.payments.paidDate')} name="payment-paid-on" type="date" disabled={!paid} value={form.paid_on} onChange={(e) => { setDated(true); set('paid_on')(e) }} />
        </div>
        <Button type="button" size="sm" variant="ghost" className="self-start" disabled={amount === null}
          onClick={() => setPaid(form.amount)}>{t('desk.payments.allPaid')}</Button>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('desk.payments.periodFrom')} name="payment-from" type="date" value={form.period_from} onChange={set('period_from')} />
          <Field label={t('desk.payments.periodTo')} name="payment-to" type="date" min={form.period_from} value={form.period_to} onChange={set('period_to')} />
        </div>
        <Field label={t('desk.payments.dueDate')} name="payment-due" type="date" value={form.due_on} onChange={set('due_on')} />
        <Field label={t('desk.payments.note')} name="payment-note" maxLength={300} value={form.note} onChange={set('note')} />
        <FormError message={error ? errorMessage(error) : null} />
        <Button disabled={amount === null || amount <= 0 || paid === null || !form.description.trim() || !form.connection_id || save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        {payment && (
          <Button type="button" variant="ghost" className="text-danger" disabled={remove.isPending}
            onClick={() => window.confirm(t('desk.payments.deleteConfirm')) && remove.mutate(payment.id, { onSuccess: onClose })}>{t('desk.payments.delete')}</Button>
        )}
      </form>
    </BottomSheet>
  )
}
