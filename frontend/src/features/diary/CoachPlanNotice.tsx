import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useCoachPlan, usePlanSeen } from './coachPlan'

/** On the first screen: the coach sent a new nutrition plan. Gone once it is opened or closed. */
export function CoachPlanNotice() {
  const { t } = useTranslation()
  const { data } = useCoachPlan()
  const seen = usePlanSeen()
  const plan = data?.plan
  if (!plan?.new || !plan.revision) return null
  return (
    <div role="status" className="mb-4 flex items-center gap-2 rounded-2xl bg-accent py-2 pl-4 pr-1 text-black">
      <p className="min-w-0 flex-1 font-bold">{t('nutritionHub.coachSentPlan')}</p>
      <Link to="/ishrana/plan" className="flex min-h-11 shrink-0 items-center rounded-xl bg-black px-4 font-semibold text-white">{t('nutritionHub.openPlan')}</Link>
      <button type="button" aria-label={t('feedback.dismiss')} onClick={() => seen.mutate(plan.revision!)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-xl">×</button>
    </div>
  )
}
