import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/ui'
import { getFormatLocale } from '../../lib/format'
import { BUDGETS, MATCH_GOALS, NO_ANSWERS, type MatchAnswers, type MatchMode } from './matchModel'
import { formatPrice } from './pricing'

const STEPS = ['goal', 'mode', 'budget'] as const

/** Three questions, one at a time; the answers become the list's filters. */
export function CoachMatchSheet({ initial = NO_ANSWERS, onDone, onClose }: { initial?: MatchAnswers; onDone: (answers: MatchAnswers) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const [answers, setAnswers] = useState(initial)
  const [step, setStep] = useState(0)
  // A fresh start marks nothing as chosen; changing earlier answers shows them.
  const [answered, setAnswered] = useState(() => (initial === NO_ANSWERS ? 0 : STEPS.length))
  const at = STEPS[step]
  const choose = (patch: Partial<MatchAnswers>) => {
    const next = { ...answers, ...patch }
    setAnswered((n) => Math.max(n, step + 1))
    setAnswers(next)
    // Without a way of training there is no common price unit: the budget question is skipped.
    if (at === 'mode' && !next.mode) return onDone({ ...next, budget: null })
    if (step < STEPS.length - 1) setStep(step + 1)
    else onDone(next)
  }
  const option = (chosen: boolean, label: string, onClick: () => void) => {
    const selected = chosen && answered > step
    return (
    <button key={label} type="button" aria-pressed={selected} onClick={onClick}
      className={`flex min-h-12 w-full items-center rounded-2xl border px-4 text-left font-semibold ${selected ? 'border-brand bg-brand-soft' : 'border-line bg-card'}`}>
      {label}
    </button>
    )
  }
  const money = (value: number) => formatPrice(String(value), 'RSD', getFormatLocale())
  const unitMode = answers.mode === 'online' ? 'online' : 'in_person'

  return (
    <BottomSheet label={t('coachSpace.match.title')} kicker={t('coachSpace.match.step', { n: step + 1, total: STEPS.length })} title={t(`coachSpace.match.q_${at}`)} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2">
        {at === 'goal' && <>
          {MATCH_GOALS.map((g) => option(answers.goal === g, t(`coachSpace.specialty.${g}`), () => choose({ goal: g })))}
          {option(answers.goal === '', t('coachSpace.match.anyGoal'), () => choose({ goal: '' }))}
        </>}
        {at === 'mode' && (['in_person', 'online', ''] as MatchMode[]).map((m) =>
          option(answers.mode === m, t(`coachSpace.match.mode_${m || 'any'}`), () => choose({ mode: m })))}
        {at === 'budget' && <>
          {BUDGETS[unitMode].map((b) => option(answers.budget === b,
            t(unitMode === 'online' ? 'coachSpace.match.budgetMonthly' : 'coachSpace.match.budgetSession', { amount: money(b) }), () => choose({ budget: b })))}
          {option(answers.budget === null, t('coachSpace.match.anyBudget'), () => choose({ budget: null }))}
        </>}
      </div>
      {at === 'mode' && <p className="mt-2 text-xs text-muted">{t('coachSpace.match.nearestHint')}</p>}
      {step > 0 && <Button variant="ghost" className="mt-3 w-full" onClick={() => setStep(step - 1)}>{t('common.back')}</Button>}
    </BottomSheet>
  )
}
