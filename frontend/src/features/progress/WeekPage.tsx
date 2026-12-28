import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useSearchParams } from 'react-router-dom'

import { useBackTo } from '../../lib/backNavigation'
import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatShortDate, toISODate } from '../../lib/format'
import { mayLeave } from '../../lib/leaveGuard'
import { useAskBeforeLeaving, useReportDirty } from '../../lib/useUnsavedWarning'
import { useAuth } from '../../lib/auth'
import { WeekCoachComments } from '../coach/WorkoutCoachComments'
import { isCollaborationChanged } from '../coach/access'
import { useCoachDashboard } from '../coach/api'
import { WeekReport } from './WeekReport'
import { useSaveCheckIn, useWeekReview, type WeekCheckIn, type WeekReview } from './weekApi'
import { canCheckIn, CHECKIN_SCALES, CHECKIN_TEXTS, mondayFromParam, shiftWeek, thisMonday, weekLabel } from './weeks'

/** "Nedelja": the week's facts and the athlete's own look back at it (also without a coach). */
export function WeekPage() {
  const { t } = useTranslation()
  const [dirty, setDirty] = useState(false)
  const back = useAskBeforeLeaving(dirty, useBackTo('/napredak'))
  const [params, setParams] = useSearchParams()
  const { me } = useAuth()
  const monday = mondayFromParam(params.get('od'), new Date())
  const current = thisMonday(new Date())
  const review = useWeekReview(monday)
  const dashboard = useCoachDashboard()
  const coach = dashboard.data?.role === 'client' ? dashboard.data.connection : null
  const hasCoach = !!coach
  // Another week shows another form: unsaved answers ask first.
  const go = (week: string) => { if (mayLeave()) setParams(week === current ? {} : { od: week }, { replace: true }) }

  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={t('week.title')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="ghost" onClick={() => go(shiftWeek(monday, -1))} aria-label={t('week.previous')}>‹</Button>
          <p className="font-semibold">{weekLabel(monday)}</p>
          <Button size="sm" variant="ghost" disabled={monday >= current} onClick={() => go(shiftWeek(monday, 1))} aria-label={t('week.next')}>›</Button>
        </div>
        {review.isLoading && <LoadingScreen />}
        {review.isError && !review.data && <FormError message={t('errors.loadFailed')} />}
        {review.data && (
          <>
            {review.data.feedback && <CoachFeedback feedback={review.data.feedback} />}
            <WeekReport review={review.data} />
            {canCheckIn(monday, current)
              ? <CheckInForm key={`${monday}:${coach?.id ?? ''}`} monday={monday} initial={review.data.check_in}
                  coach={coach ? { id: coach.id, name: coach.coach.name } : null} coachKnown={!!dashboard.data}
                  onCoachChanged={() => void dashboard.refetch()} onDirty={setDirty} />
              : <p className="text-sm text-muted">{t('week.tooOld')}</p>}
            {hasCoach && me && <WeekCoachComments weekStart={monday} selfId={me.id} />}
          </>
        )}
      </div>
    </div>
  )
}

/** The coach looked at this week: what the two agreed for the next one. */
function CoachFeedback({ feedback }: { feedback: NonNullable<WeekReview['feedback']> }) {
  const { t } = useTranslation()
  return (
    <Card title={t('desk.feedback.fromCoach')}>
      <p className="text-sm text-muted">{t('desk.feedback.reviewedOn', { date: formatShortDate(toISODate(new Date(feedback.reviewed_at))) })}</p>
      {feedback.next_steps && (
        <>
          <p className="mt-2 text-sm font-semibold">{t('desk.feedback.nextSteps')}</p>
          <p className="whitespace-pre-wrap text-sm">{feedback.next_steps}</p>
        </>
      )}
    </Card>
  )
}

const EMPTY: WeekCheckIn = { energy: null, progress: null, nutrition: null, satisfaction: null, hardest: '', notes: '', week_rating: null, sleep: null, recovery: null, change_wish: '' }

function CheckInForm({ monday, initial, coach, coachKnown, onCoachChanged, onDirty }: {
  monday: string
  initial: WeekCheckIn | null
  /** The coach shown on this form (from the dashboard); the athlete decides whether he sees it. */
  coach: { id: string; name: string } | null
  coachKnown: boolean
  onCoachChanged: () => void
  onDirty: (dirty: boolean) => void
}) {
  const { t } = useTranslation()
  const save = useSaveCheckIn(monday)
  const hasCoach = !!coach
  const [answers, setAnswers] = useState<WeekCheckIn>(initial ?? EMPTY)
  const [share, setShare] = useState(() => (initial ? initial.shared_with_coach !== false : true))
  const [saved, setSaved] = useState(() => JSON.stringify([answers, share]))
  const now = JSON.stringify([answers, share])
  useReportDirty(now !== saved, onDirty)
  // Opened to be filled in (from the coach tab or a reminder): the form is under the week's report.
  const { hash } = useLocation()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (hash === '#osvrt') box.current?.scrollIntoView({ block: 'start' }) }, [hash])
  const scales = CHECKIN_SCALES.filter((f) => f !== 'satisfaction' || hasCoach)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const { energy, progress, nutrition, satisfaction, week_rating = null, sleep = null, recovery = null } = answers
    save.mutate(
      { energy, progress, nutrition, satisfaction, week_rating, sleep, recovery, hardest: answers.hardest.trim(),
        change_wish: (answers.change_wish ?? '').trim(), notes: answers.notes.trim(), share_with: coach && share ? coach.id : null },
      { onSuccess: () => setSaved(now), onError: (error) => { if (isCollaborationChanged(error)) onCoachChanged() } },
    )
  }
  return (
    <div ref={box} className="scroll-mt-20">
    <Card title={t('week.checkInTitle')}>
      <p className="mb-3 text-sm text-muted">{hasCoach ? t('week.checkInCoachHint') : t('week.checkInHint')}</p>
      {hasCoach && initial && !initial.shared_with_coach && <p className="mb-3 text-sm">{t('week.privateUntilSaved')}</p>}
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {scales.map((field) => (
          <fieldset key={field}>
            <legend className="mb-1.5 text-sm font-medium">{t(`week.q.${field}`)}</legend>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((value) => (
                <button key={value} type="button" aria-pressed={answers[field] === value}
                  onClick={() => setAnswers((a) => ({ ...a, [field]: a[field] === value ? null : value }))}
                  className={`min-h-11 flex-1 rounded-xl border-2 text-sm font-semibold ${answers[field] === value ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-card'}`}>
                  {value}
                </button>
              ))}
            </div>
            <p className="mt-1 flex justify-between text-xs text-muted"><span>{t('week.scaleLow')}</span><span>{t('week.scaleHigh')}</span></p>
          </fieldset>
        ))}
        {CHECKIN_TEXTS.map((field) => (
          <div key={field} className="flex flex-col gap-1.5">
            <label htmlFor={`checkin-${field}`} className="text-sm font-medium">{t(`week.q.${field}`)} ({t('common.optional')})</label>
            <textarea id={`checkin-${field}`} rows={field === 'notes' ? 3 : 2} maxLength={field === 'notes' ? 1000 : 500} value={answers[field] ?? ''}
              onChange={(e) => setAnswers((a) => ({ ...a, [field]: e.target.value }))}
              className="w-full rounded-2xl border border-line bg-card p-3 outline-none focus:border-brand" />
          </div>
        ))}
        {coach && (
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="size-5 accent-brand" />
            {t('week.shareWith', { name: coach.name })}
          </label>
        )}
        <FormError message={isCollaborationChanged(save.error) ? t('week.coachChanged') : save.error ? errorMessage(save.error) : null} />
        <Button disabled={save.isPending || !coachKnown}>{save.isPending ? t('common.saving') : t('week.save')}</Button>
        {save.isSuccess && now === saved && <p role="status" className="text-sm text-brand-dark">{t('week.saved')}</p>}
      </form>
    </Card>
    </div>
  )
}
