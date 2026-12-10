import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import nutritionPhoto from '../../assets/photos/nutrition.webp'
import { ActionFeedback } from '../../components/ActionFeedback'
import { useDiaryFeedback } from './feedback'
import { Button, Card, FormError, PageHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { errorMessage } from '../../lib/api'
import { addDays, formatDecimal, formatLongDate, fromISODate, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { fmtValue } from '../nutrition/macroFormat'
import { useCreateSavedMeal } from './api'
import { CoachPlanRow } from './CoachPlanRow'
import { WeeklyCoachNutrition } from './WeeklyCoachNutrition'
import { GroceryListCard } from './GroceryListCard'
import { WeeklyMealPlan } from './WeeklyMealPlan'
import { mealLabel, mealSettings, visibleMeals } from './meals'
import { MAX_SAVED_MEAL_ITEMS, MAX_SAVED_MEAL_NAME_LENGTH, savedMealConflict, savedMealDraftIssue, withRetryMealId } from './savedMealValidation'
import { copyEntry, savedItemFromEntry, totals, type DayTotals, type DisplayDay, type MacroTotal } from './model'
import { RemainingLine, TargetSuggestions } from './TargetSuggestions'
import { discardRejectedDayOps, loadDayEntries, saveDrafts, setDayStatus, useDiaryDay } from './store'
import type { DayStatus, DayTarget, DiaryEntry, MealKey } from './types'

/** Dnevnik hrane za jedan dan: obroci, zbir i status dana. Datum je u adresi (?datum=). */
export function DiaryPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const [params, setParams] = useSearchParams()
  const today = toISODate(new Date())
  const date = params.get('datum') ?? today
  const { day, offline } = useDiaryDay(me?.id, date)
  const settings = mealSettings(me?.profile.meals)
  const { notice, publish, dismiss } = useDiaryFeedback(me?.id, date)

  const go = (n: number) => { dismiss(); setParams({ datum: addDays(date, n) }, { replace: true }) }

  return (
    <>
      <PageHeader title={t('nutrition.title')} photo={nutritionPhoto} />
      <div className="flex flex-col gap-4 px-4 pb-8">
        <div className="flex items-center justify-between rounded-3xl bg-card p-2 shadow-sm ring-1 ring-line/60">
          <NavButton label={t('diary.prevDay')} path="M15 18l-6-6 6-6" onClick={() => go(-1)} />
          <p className="text-center font-semibold">{dayLabel(date, today, t)}</p>
          <NavButton label={t('diary.nextDay')} path="M9 18l6-6-6-6" onClick={() => go(1)} />
        </div>

        {offline && <p className="rounded-xl bg-accent/15 px-4 py-2 text-sm">{t('diary.offline')}</p>}
        {notice && <ActionFeedback message={notice.message} kind={notice.kind} detail={notice.kind === 'queued' ? t('feedback.queuedDetail') : undefined} floating onDismiss={dismiss} />}

        {day && (
          <>
            {day.errors.size > 0 && me && (
              <div role="alert" className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm">
                <p>{t('diary.rejectedChanges', { count: day.errors.size })}</p>
                {[...day.errors.entries()].map(([id, message]) => (
                  <p key={id} className="mt-1 text-muted">{message}</p>
                ))}
                <button type="button" className="mt-2 underline" onClick={() => {
                  void discardRejectedDayOps(me.id, date).catch((cause) => publish(errorMessage(cause), 'error'))
                }}>
                  {t('diary.dismissRejected')}
                </button>
              </div>
            )}
            <TotalsCard totals={totals(day.entries)} target={day.target ?? null} past={date < toISODate(new Date())} />
            {date === today && day.target && (
              <TargetSuggestions date={date} totals={totals(day.entries)} target={day.target} settings={settings} />
            )}
            {me && !me.profile.is_coach && <WeeklyCoachNutrition key={`coach:${me.id}:${date}`} ownerId={me.id} date={date} settings={settings} />}
            {me && <WeeklyMealPlan key={`${me.id}:${date}`} ownerId={me.id} date={date} settings={settings} />}
            {me && <GroceryListCard key={me.id} ownerId={me.id} date={date} isCoach={!!me.profile.is_coach} />}
            {visibleMeals(settings, day.entries).map((m) => (
              <MealCard key={m.key} date={date} meal={m.key} label={mealLabel(m.key, settings, t)} day={day} onNotice={publish} />
            ))}
            <StatusCard key={date} date={date} day={day} ownerId={me?.id} onNotice={publish} />
          </>
        )}

        <Link to="/ishrana/namirnice" className="py-3 text-center font-semibold text-brand-dark">
          {t('diary.foodsDb')} →
        </Link>
      </div>
    </>
  )
}

function dayLabel(date: string, today: string, t: (k: string) => string): string {
  if (date === today) return t('diary.today')
  if (date === addDays(today, -1)) return t('diary.yesterday')
  if (date === addDays(today, 1)) return t('diary.tomorrow')
  return formatLongDate(fromISODate(date))
}

function NavButton({ label, path, onClick }: { label: string; path: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex size-12 items-center justify-center rounded-xl active:bg-brand-soft">
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  )
}

/** Zbir dana i cilj. Razlika do cilja je neutralna: bez crvenog upozorenja za prekoračenje. */
function TotalsCard({ totals: tot, target, past }: { totals: DayTotals; target: DayTarget | null; past: boolean }) {
  const { t } = useTranslation()
  const macros: [string, MacroTotal, number | null][] = [
    [t('nutrition.protein'), tot.protein, target?.protein_g ?? null],
    [t('nutrition.carbs'), tot.carbs, target?.carbs_g ?? null],
    [t('nutrition.fat'), tot.fat, target?.fat_g ?? null],
  ]
  const anyUnknown = macros.some(([, m]) => m.unknown > 0)
  const progress = target && target.kcal > 0 ? Math.min(100, Math.max(0, tot.kcal / target.kcal * 100)) : 0
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{t('diary.dayTotals')}</p>
        {(target || !past) && (
          <Link to="/ishrana/cilj" className="-my-2 flex min-h-11 items-center text-sm font-semibold text-brand-dark">
            {target ? t('diary.targetLink') : t('diary.setTarget')}
          </Link>
        )}
      </div>
      <p className="dashboard-metric mt-2 tabular-nums">
        {tot.kcal}
        {target && <span className="text-xl font-semibold text-muted"> / {formatDecimal(target.kcal)}</span>}{' '}
        <span className="text-base font-medium text-muted">{t('nutrition.kcal')}</span>
      </p>
      {target && <><div className="mt-2 h-2 overflow-hidden rounded-full bg-surface ring-1 ring-line" role="progressbar" aria-label={t('diary.dayTotals')} aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-brand" style={{ width: `${progress}%` }} /></div><RemainingLine totals={tot} target={target} /></>}
      <dl className="mt-2 grid grid-cols-3 gap-2">
        {macros.map(([label, m, goal]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">
              {formatDecimal(m.value)}
              {goal !== null && <span className="font-normal text-muted"> / {formatDecimal(goal)}</span>} g
            </dd>
            {goal !== null && goal > 0 && m.unknown === 0 && <dd className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface ring-1 ring-line"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.max(0, m.value / goal * 100))}%` }} /></dd>}
            {m.unknown > 0 && <dd className="text-xs text-muted">{t('diary.unknownMacro', { count: m.unknown })}</dd>}
          </div>
        ))}
      </dl>
      {anyUnknown && <p className="mt-2 text-xs text-muted">{t('diary.unknownNote')}</p>}
    </Card>
  )
}

function MealCard({
  date,
  meal,
  label,
  day,
  onNotice,
}: {
  date: string
  meal: MealKey
  label: string
  day: DisplayDay
  onNotice: (message: string, kind?: 'queued' | 'success' | 'info' | 'error') => void
}) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const createSaved = useCreateSavedMeal()
  const [menuOpen, setMenuOpen] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const [saveError, setSaveError] = useState<string | null>(null)
  const copying = useRef(false)
  const [copyPending, setCopyPending] = useState(false)
  // A lost POST response must not cause a second saved-meal ID on retry.
  const pendingSavedMealId = useRef<string | null>(null)
  const entries = day.entries.filter((e) => e.meal === meal)
  const kcal = Math.round(entries.reduce((sum, e) => sum + Number(e.kcal), 0))

  // Kopira isti obrok od juče; kopiranje ne menja status dana.
  const copyYesterday = async () => {
    if (copying.current || !me) return
    copying.current = true
    setCopyPending(true)
    setMenuOpen(false)
    setSaveError(null)
    try {
      const source = (await loadDayEntries(me.id, addDays(date, -1))).filter((e) => e.meal === meal)
      if (!source.length) return onNotice(t('diary.copyNothing'), 'info')
      const now = new Date()
      await saveDrafts(me.id, source.map((e) => copyEntry(e, uuid(), date, meal, now)))
      onNotice(t('diary.copied', { count: source.length }))
    } catch (cause) {
      setSaveError(errorMessage(cause))
    } finally {
      copying.current = false
      setCopyPending(false)
    }
  }

  const saveAsMeal = () => {
    if (createSaved.isPending) return
    setMenuOpen(false)
    setSaveError(null)
    createSaved.reset()
    // Do not leave a previous success banner visible if this attempt fails.
    onNotice('')
    const name = window.prompt(t('diary.saveAsMealPrompt'), label)?.trim()
    if (!name) return
    const issue = savedMealDraftIssue(name, entries.length)
    if (issue === 'nameTooLong') {
      setSaveError(t('diary.savedMealNameTooLong', { max: MAX_SAVED_MEAL_NAME_LENGTH }))
      return
    }
    if (issue === 'tooManyItems') {
      setSaveError(t('diary.savedMealTooManyItems', { max: MAX_SAVED_MEAL_ITEMS }))
      return
    }
    const body = withRetryMealId(pendingSavedMealId.current, uuid(), name, entries.map(savedItemFromEntry))
    pendingSavedMealId.current = body.id
    createSaved.mutate(body, {
      onSuccess: () => {
        pendingSavedMealId.current = null
        onNotice(t('diary.savedMealCreated', { name }), 'success')
      },
      onError: (error) => {
        // A divergent retry cannot overwrite an existing saved meal.
        // Drop this ID so the next user attempt can start anew, while the
        // mutation hook refreshes the existing meal in the saved-meals list.
        if (savedMealConflict(error)) pendingSavedMealId.current = null
      },
    })
  }
  return (
    <section className="rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
      <div className="flex items-center justify-between gap-2 pl-4 pr-1 pt-1">
        <h2 className="flex-1">
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)} className="flex min-h-11 w-full items-center gap-2 text-left font-semibold text-brand-dark">
            <span>{label}</span><span aria-hidden className="text-muted">{expanded ? '⌃' : '⌄'}</span>
          </button>
        </h2>
        <span className="text-sm tabular-nums text-muted">
          {kcal} {t('nutrition.kcal')}
        </span>
        <button
          type="button"
          aria-label={t('diary.moreOptions')}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
          className="flex size-11 items-center justify-center rounded-full text-xl text-muted active:bg-line"
        >
          ⋯
        </button>
      </div>
      {menuOpen && (
        <div className="mx-4 mb-1 flex flex-col rounded-xl bg-surface ring-1 ring-line">
          <button type="button" disabled={copyPending} onClick={() => void copyYesterday()} className="min-h-11 px-4 text-left font-medium active:bg-brand-soft disabled:opacity-50">
            {t('diary.copyYesterday')}
          </button>
          {entries.length > 0 && (
            <button type="button" disabled={createSaved.isPending} onClick={saveAsMeal} className="min-h-11 border-t border-line px-4 text-left font-medium active:bg-brand-soft disabled:opacity-50">
              {t('diary.saveAsMeal')}
            </button>
          )}
        </div>
      )}
      <div className="px-4">
        <FormError message={saveError ?? (createSaved.error ? errorMessage(createSaved.error) : null)} />
      </div>
      <CoachPlanRow date={date} meal={meal} onNotice={onNotice} />
      <ul className="px-4" hidden={!expanded}>
        {entries.length === 0 && <li className="py-2 text-sm text-muted">{t('diary.emptyMeal')}</li>}
        {entries.map((entry) => (
          <EntryRow key={entry.id} entry={entry} pending={day.pendingIds.has(entry.id)} error={day.errors.get(entry.id)} />
        ))}
      </ul>
      <Link
        to={`/ishrana/dodaj?datum=${date}&obrok=${meal}`}
        className="flex min-h-12 items-center justify-center rounded-b-2xl border-t border-line font-semibold text-brand-dark active:bg-brand-soft"
      >
        {t('diary.add')}
      </Link>
    </section>
  )
}

function EntryRow({ entry, pending, error }: { entry: DiaryEntry; pending: boolean; error?: string }) {
  const { t } = useTranslation()
  const amount = entry.portion_name || (entry.grams ? `${formatDecimal(Number(entry.grams))} g` : '')
  return (
    <li className="border-b border-line last:border-0">
      <Link to={`/ishrana/stavka?stavka=${entry.id}&datum=${entry.date}`} className="flex items-center gap-3 py-2.5 active:bg-brand-soft">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{entry.name}</span>
          <span className="block text-sm text-muted">
            {amount}
            {amount && ' · '}
            {t('nutrition.proteinShort')} {fmtValue(entry.protein_g)} · {t('nutrition.carbsShort')} {fmtValue(entry.carbs_g)} ·{' '}
            {t('nutrition.fatShort')} {fmtValue(entry.fat_g)}
          </span>
          {pending && !error && <span className="text-xs font-medium text-muted">{t('diary.pending')}</span>}
          {error && <span className="text-xs font-medium text-danger">{t('diary.rejected', { error })}</span>}
        </span>
        <span className="font-semibold tabular-nums">{Math.round(Number(entry.kcal))}</span>
      </Link>
    </li>
  )
}

function StatusCard({ date, day, ownerId, onNotice }: { date: string; day: DisplayDay; ownerId: string | undefined; onNotice: (message: string) => void }) {
  const { t } = useTranslation()
  // Dan bez unosa i bez oznake se jasno razlikuje od dana "u toku".
  const status: DayStatus | 'none' = day.status ?? (day.entries.length ? 'in_progress' : 'none')
  const [error, setError] = useState<string | null>(null)
  const set = (s: DayStatus) => {
    if (!ownerId) return
    setError(null)
    void setDayStatus(ownerId, date, s).then(() => onNotice(t('feedback.dayUpdated'))).catch((cause) => setError(errorMessage(cause)))
  }

  return (
    <Card>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-muted">{t('diary.statusTitle')}</p>
        <span className="rounded-full bg-brand-soft px-3 py-1 text-sm font-semibold text-brand-dark">{t(`diary.status_${status}`)}</span>
      </div>
      <p className="mt-2 text-sm text-muted">{t(status === 'complete' ? 'diary.completeDone' : 'diary.completeHint')}</p>
      <div className="mt-3 flex flex-col gap-2">
        <FormError message={error} />
        {status !== 'complete' && <Button onClick={() => set('complete')}>{t('diary.markComplete')}</Button>}
        {status === 'in_progress' && (
          <Button variant="secondary" onClick={() => set('incomplete')}>
            {t('diary.markIncomplete')}
          </Button>
        )}
        {(status === 'complete' || status === 'incomplete') && (
          <Button variant="ghost" onClick={() => set('in_progress')}>
            {t('diary.markInProgress')}
          </Button>
        )}
      </div>
    </Card>
  )
}
