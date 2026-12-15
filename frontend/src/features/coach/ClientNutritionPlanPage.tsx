import { useCallback, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { BottomSheet } from '../../components/BottomSheet'
import { Button, Card, Field, FormError, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAskBeforeBack, useBackTo, useCloseOnBack } from '../../lib/backNavigation'
import { useUnsavedWarning } from '../../lib/useUnsavedWarning'
import { uuid } from '../../lib/uuid'
import { useSavedMeals, useSaveMeal } from '../diary/api'
import { ChooseMeal } from '../diary/ChooseMeal'
import { MealItems } from '../diary/MealItems'
import { nextMealNumber, rowItem, rowsOf, savedMealItems, useRowsIssue } from '../diary/mealRows'
import { MAX_SAVED_MEAL_NAME_LENGTH } from '../diary/savedMealValidation'
import { MEALS, type MealKey } from '../diary/types'
import { usePlaceName } from '../diary/usePlaceName'
import { itemsTotals, MIN_PLAN_ROWS, planItems, tableRows } from '../diary/weeklyPlan'
import { MealCell, WeekTable } from '../diary/WeekTable'
import { ImportNutrition } from '../import/ImportNutrition'
import { toPlanItems } from '../import/resolveNutrition'
import { WorkoutOptions } from '../training/WorkoutOptions'
import { isCollaborationChanged } from './access'
import { useCoachClient } from './api'
import { useClientGuard } from './guard'
import { useClientNutritionPlan, useSendNutritionPlan } from './nutritionPlanApi'
import { NutritionTemplates } from './NutritionTemplates'
import type { Weekday } from './plansApi'
import { isGone, plannedItems, sameAttempt, weeklyInput, type Attempt, type ClientPlan, type WeeklyItem } from './weeklyNutrition'

interface Place { weekday: Weekday; meal: MealKey }

/** The week a coach puts together for a client and sends to him; it takes the place of the one he has. */
export function ClientNutritionPlanPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const name = useCoachClient(id).data?.connection.client.name
  const { key, query } = useClientNutritionPlan(id)
  const guard = useClientGuard(id, query, { key, redact: (d) => ({ ...d, items: [], allowed: false }) })
  const data = guard.state === 'ok' ? query.data : undefined
  const client = `/trener/klijenti/${id}`
  const toClient = useBackTo(client)
  const title = name ? `${t('diary.weekPlanTitle')} · ${name}` : t('diary.weekPlanTitle')
  if (data?.allowed) return <PlanEditor key={data.access.connection_id} clientId={id} data={data} title={title} onLeave={() => navigate(`${client}?tab=nutrition`, { replace: true })} />
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={title} onBack={toClient} />
      <div className="mx-auto max-w-xl p-4">
        {guard.state === 'revoked' ? <FormError message={t('coachSpace.client.noAccess')} />
          : data ? <Card><p>{t('coachSpace.mealPlan.notAllowed')}</p></Card>
            : query.isError ? <FormError message={t('errors.loadFailed')} /> : <p className="text-center text-muted">{t('common.loading')}</p>}
      </div>
    </div>
  )
}

function PlanEditor({ clientId, data, title, onLeave }: { clientId: string; data: ClientPlan; title: string; onLeave: () => void }) {
  const { t } = useTranslation()
  const placeName = usePlaceName()
  const meals = useSavedMeals()
  const send = useSendNutritionPlan(clientId)
  /** What the client has; the draft starts from it. */
  const [base, setBase] = useState({ revision: data.revision, items: data.items })
  const [items, setItems] = useState(data.items)
  const [extended, setExtended] = useState(0)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [choosing, setChoosing] = useState<Place | null>(null)
  const [opened, setOpened] = useState<Place | null>(null)
  const [editing, setEditing] = useState<(Place & { isNew: boolean }) | null>(null)
  const [done, setDone] = useState<{ text: string; detail?: string; undo?: WeeklyItem[] } | null>(null)
  const forget = useCallback(() => setDone(null), [setDone])
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)

  const sentNotice = (sent: WeeklyItem[]) => (sent.length
    ? { text: t('coachSpace.weekNutrition.sent'), detail: t('coachSpace.weekNutrition.sentDetail') }
    : { text: t('coachSpace.weekNutrition.takenAway') })

  const input = weeklyInput(items)
  const dirty = JSON.stringify(input) !== JSON.stringify(weeklyInput(base.items))
  const signature = JSON.stringify([input, base.revision])
  const arrived = !!attempt && data.revision === attempt.id && attempt.signature === signature
  // A newer plan: shown at once when nothing here would be lost, also when it is this one whose answer got lost.
  if (data.revision !== base.revision && (!dirty || arrived)) {
    setBase({ revision: data.revision, items: data.items })
    setItems(data.items)
    if (arrived) setDone(sentNotice(data.items))
  }
  const stale = data.revision !== base.revision && dirty && !arrived

  const confirmLeave = useUnsavedWarning(dirty)
  const allowLeaving = useAskBeforeBack(dirty, t('common.leaveUnsaved'))
  const leave = () => confirmLeave(() => { allowLeaving(); onLeave() })
  useCloseOnBack(leave, dirty)

  const rows = tableRows(items, extended)
  const at = (p: Place) => planItems(items, p.weekday, p.meal)
  const change = (next: WeeklyItem[]) => { setItems(next); setDone(null); setError(null); send.reset() }
  const put = (p: Place, next: WeeklyItem[]) => change([...items.filter((i) => i.weekday !== p.weekday || i.meal !== p.meal), ...next])
  const nameAt = (p: Place) => at(p)[0]?.meal_name || t('nutritionHub.unnamedMeal')

  const removeRow = () => {
    const meal = rows[rows.length - 1]
    const count = new Set(items.filter((i) => i.meal === meal).map((i) => i.weekday)).size
    if (count && !window.confirm(t('nutritionHub.removeRowConfirm', { count }))) return
    if (count) change(items.filter((i) => i.meal !== meal))
    setExtended(rows.length - 1)
  }
  const submit = () => {
    if (send.isPending || stale) return
    if (items.some((i) => isGone(i) || i.alternatives?.some((o) => !o.food))) return setError(t('nutritionHub.foodGone'))
    if (!items.length && !window.confirm(t('coachSpace.weekNutrition.emptyConfirm'))) return
    setError(null)
    const next = sameAttempt(attempt, [input, base.revision], uuid)
    setAttempt(next)
    send.mutate({ connection_id: data.access.connection_id, items: input, expected_revision: base.revision, request_id: next.id }, {
      onSuccess: (sent) => {
        setBase({ revision: sent.revision, items: sent.items })
        setItems(sent.items)
        setAttempt(null)
        setDone(sentNotice(sent.items))
      },
    })
  }
  const reached = send.variables?.request_id === data.revision
  const shownError = error ?? (send.isError && !reached ? (isCollaborationChanged(send.error) ? t('coachSpace.collaborationChanged') : errorMessage(send.error)) : null)

  if (importing) {
    return (
      <ImportNutrition onBack={() => setImporting(false)} doneLabel={t('importPlan.nutrition.toTable')} onDone={(week) => {
        if (items.length && !window.confirm(t('coachSpace.weekNutrition.loadConfirm'))) return
        change(toPlanItems(week))
        setImporting(false)
      }} />
    )
  }
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={title} onBack={leave} />
      <fieldset disabled={send.isPending} className="mx-auto flex min-w-0 max-w-7xl flex-col gap-3 py-4">
        <div className="mx-auto w-full max-w-xl px-4"><Button variant="secondary" className="w-full" onClick={() => setImporting(true)}>{t('importPlan.nutrition.title')}</Button></div>
        <WeekTable today={null} rows={rows} totals={(weekday) => itemsTotals(planItems(items, weekday))}
          cell={(weekday, meal) => {
            const here = { weekday, meal }
            const planned = at(here)
            return <MealCell name={planned[0]?.meal_name} items={planned} place={placeName(weekday, meal)} onClick={() => (planned.length ? setOpened(here) : setChoosing(here))} />
          }} />
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4">
          {rows.length < MEALS.length && <Button variant="secondary" onClick={() => setExtended(rows.length + 1)}>+ {t('nutritionHub.extendPlan')}</Button>}
          {rows.length > MIN_PLAN_ROWS && <Button variant="ghost" className="text-danger" onClick={removeRow}>{t('nutritionHub.removeRow')}</Button>}
          {stale && (
            <div role="alert" className="rounded-xl bg-accent/15 px-4 py-3 text-sm">
              <p>{t('coachSpace.weekNutrition.staleDraft')}</p>
              <Button variant="secondary" size="sm" className="mt-2" onClick={() => {
                if (!window.confirm(t('coachSpace.weekNutrition.loadConfirm'))) return
                setBase({ revision: data.revision, items: data.items })
                change(data.items)
              }}>{t('coachSpace.weekNutrition.reloadDraft')}</Button>
            </div>
          )}
          <FormError message={shownError} />
          <Button disabled={!dirty || stale || send.isPending} onClick={submit}>{t(send.isPending ? 'coachSpace.weekNutrition.sending' : 'coachSpace.weekNutrition.send')}</Button>
          <p className="text-center text-sm text-muted">{t(data.assigned ? 'coachSpace.weekNutrition.replacesOld' : 'coachSpace.weekNutrition.hint')}</p>
          <NutritionTemplates items={items} onLoad={change} />
        </div>
      </fieldset>

      {choosing && (
        <ChooseMeal title={placeName(choosing.weekday, choosing.meal)} meals={meals.data ?? []} error={meals.isError ? t('errors.loadFailed') : null}
          onNew={() => { setEditing({ ...choosing, isNew: true }); setChoosing(null) }} onClose={() => setChoosing(null)}
          onPick={(meal) => { put(choosing, plannedItems(meal, choosing.weekday, choosing.meal)); setChoosing(null) }} />
      )}
      {opened && (
        <WorkoutOptions title={nameAt(opened)} kicker={placeName(opened.weekday, opened.meal)} editLabel={t('nutritionHub.editMeal')} editNote={t('coachSpace.weekNutrition.editHere')}
          onEdit={() => { setEditing({ ...opened, isNew: false }); setOpened(null) }} removeLabel={t('nutritionHub.removeFromDay')} busy={false} error={null}
          also={{ label: t('nutritionHub.replaceMeal'), onClick: () => { setChoosing(opened); setOpened(null) } }} onClose={() => setOpened(null)}
          onRemove={() => { put(opened, []); setDone({ text: t('nutritionHub.removed', { name: nameAt(opened) }), undo: items }); setOpened(null) }} />
      )}
      {editing && (
        <PlannedMeal place={placeName(editing.weekday, editing.meal)} isNew={editing.isNew} name={editing.isNew ? '' : at(editing)[0]?.meal_name ?? ''} items={editing.isNew ? [] : at(editing)}
          onClose={() => setEditing(null)} onSave={(name, next) => { put(editing, plannedItems({ name, items: next }, editing.weekday, editing.meal)); setEditing(null) }} />
      )}
      {done && (
        <ActionFeedback floating kind={done.undo ? 'info' : 'success'} message={done.text} detail={done.detail} onDismiss={forget}
          action={done.undo && { label: t('workoutOptions.undo'), onClick: () => change(done.undo!) }} />
      )}
    </div>
  )
}

/** A meal of this plan: changed only here, or a new one, which is kept among the coach's own meals as well. */
function PlannedMeal({ place, isNew, name: initialName, items, onSave, onClose }: {
  place: string; isNew: boolean; name: string; items: WeeklyItem[]; onSave: (name: string, items: WeeklyItem[]) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const meals = useSavedMeals()
  const save = useSaveMeal(true)
  const issue = useRowsIssue()
  const [id] = useState(uuid)
  const [defaultName] = useState(() => initialName || (isNew ? t('nutritionHub.mealNumber', { number: nextMealNumber(meals.data ?? [], (number) => t('nutritionHub.mealNumber', { number })) }) : ''))
  const [name, setName] = useState(initialName)
  const [rows, setRows] = useState(() => rowsOf(items))
  const [error, setError] = useState<string | null>(null)
  const fingerprint = JSON.stringify([name, rows])
  const [initial] = useState(fingerprint)
  const close = () => { if (fingerprint === initial || window.confirm(t('common.leaveUnsaved'))) onClose() }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (save.isPending) return
    const bad = issue(rows)
    setError(bad)
    if (bad) return
    const finalName = name.trim() || defaultName
    const ready = rows.map((row) => rowItem(row) as WeeklyItem)
    if (!isNew) return onSave(finalName, ready)
    save.mutate({ id, name: finalName, items: savedMealItems(rows) }, { onSuccess: () => onSave(finalName, ready) })
  }
  return (
    <BottomSheet label={t(isNew ? 'nutritionHub.newMeal' : 'nutritionHub.editMeal')} kicker={place} title={name.trim() || defaultName || t('nutritionHub.unnamedMeal')} onClose={close}>
      <form className="mt-3 flex flex-col gap-3 pb-2" onSubmit={onSubmit} noValidate>
        <Field label={`${t('nutritionHub.mealName')} (${t('common.optional')})`} name="name" placeholder={defaultName} maxLength={MAX_SAVED_MEAL_NAME_LENGTH} value={name} onChange={(e) => setName(e.target.value)} />
        <MealItems rows={rows} onChange={setRows} startPicking={isNew} withAlternatives={!isNew} />
        <FormError message={error ?? (save.isError ? errorMessage(save.error) : null)} />
        <Button type="submit" disabled={save.isPending}>{t(save.isPending ? 'common.saving' : 'coachSpace.weekNutrition.toPlan')}</Button>
      </form>
    </BottomSheet>
  )
}
