import { useTranslation } from 'react-i18next'

import trainingPhoto from '../../assets/photos/training.webp'
import { HubLink } from '../../components/HubLink'
import { PageHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { useMyPlan } from '../coach/plansApi'
import { planDate } from '../coach/plans'
import { athleteToday } from '../progress/streakModel'
import { ActiveWorkoutBanner } from '../workout/ActiveWorkoutBanner'
import { IMPORT_ICON } from '../import/icon'
import { usePendingSessions } from '../workout/outbox'
import { useHistory } from '../workout/useHistory'
import { useRoutines } from './api'
import { programStatus, programToday } from './myProgram'
import { useMyProgram } from './myProgramApi'
import { useProgramsHidden } from './programsPref'
import { RoutineFeedback } from './RoutineFeedback'

const ICONS = {
  program: 'M7 3v4M17 3v4M4 9h16M5 5h14v15H5zM8 13h.01M12 13h.01M16 13h.01M8 16.5h.01M12 16.5h.01',
  workouts: 'M4 9v6M8 7v10M16 7v10M20 9v6M8 12h8',
  programs: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-7 3.3M4 3v4h4M12 7v5l3 2',
  suggestions: 'M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-2 0-5 1-9z',
}

/** Training: the program first, then one's own workouts, the suggestions and the history. */
export function TrainingPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const { data: routines } = useRoutines()
  const { data: program } = useMyProgram()
  const coachPlan = useMyPlan(!!me && !me.profile.is_coach, true)
  const assigned = coachPlan.data?.versions.find((v) => v.state === 'current') ?? coachPlan.data?.versions.find((v) => v.state === 'upcoming')
  const suggestionsHidden = useProgramsHidden(me?.id)
  // Loaded here too, so the copy on the phone is fresh before the history is opened offline.
  useHistory(me?.id)
  const unsent = usePendingSessions(me?.id)?.length ?? 0

  const today = athleteToday()
  const status = program ? programStatus(program, today) : null
  const planned = programToday(program, routines, today)
  let programText = t('trainingHub.programText')
  if (program && status?.state === 'upcoming') programText = t('trainingHub.programUpcoming', { name: program.name })
  else if (program && status) {
    programText = t('trainingHub.programWeek', { week: status.week, count: program.weeks.length })
    if (planned) programText += ` · ${planned.routine ? (program.next_slot ? t('today.nextWorkout') + ': ' + planned.routine.name : t('trainingHub.today', { name: planned.routine.name })) : t('trainingHub.todayRest')}`
  }

  return (
    <>
      <PageHeader title={t('training.title')} subtitle={t('trainingHub.subtitle')} photo={trainingPhoto} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        <RoutineFeedback scope="/trening" />
        <ActiveWorkoutBanner />
        {assigned && !coachPlan.isError && <HubLink to="/trening/od-trenera" icon={ICONS.program} title={t('trainingHub.assignedProgram')}
          text={`${assigned.name} · ${assigned.state === 'upcoming' ? t('coachSpace.plan.from', { from: planDate(assigned.valid_from) }) : t('trainingHub.programWeek', { week: assigned.week ?? 1, count: assigned.program_weeks?.length ?? 1 })}`} accent />}
        <HubLink to="/trening/program" icon={ICONS.program} title={t('trainingHub.program')} text={programText} accent />
        <HubLink to="/trening/moji" icon={ICONS.workouts} title={t('trainingHub.workouts')}
          text={routines?.length ? t('trainingHub.workoutsCount', { count: routines.length }) : t('trainingHub.workoutsText')} />
        {!suggestionsHidden && (
          <HubLink to="/trening/predlozi/programi" icon={ICONS.programs} title={t('trainingHub.suggestions')} text={t('trainingHub.suggestionsText')} />
        )}
        <HubLink to="/trening/unos" icon={IMPORT_ICON} title={t('importPlan.training.title')} text={t('importPlan.files')} />
        <HubLink to="/trening/istorija" icon={ICONS.history} title={t('trainingHub.history')} text={unsent ? t('trainingHub.historyUnsent', { count: unsent }) : t('trainingHub.historyText')} />
      </div>
    </>
  )
}
