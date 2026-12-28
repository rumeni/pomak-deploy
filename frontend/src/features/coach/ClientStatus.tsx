import { useTranslation } from 'react-i18next'

import { Segments } from '../../components/Viz'
import { adherenceText, type Adherence, type Signal } from './board'

const TONE: Record<Signal, string> = {
  attention: 'bg-accent text-white',
  review: 'bg-brand-soft text-brand-dark',
  no_program: 'bg-accent/15 text-ink',
  program_ending: 'bg-accent/15 text-ink',
  package_ending: 'bg-accent/15 text-ink',
  no_data: 'bg-line text-muted',
  ok: 'bg-line text-ink',
  paused: 'bg-line text-muted',
}

/** What there is to do about a client. The words carry the meaning, the colour only helps. */
export function StatusChip({ status }: { status: Signal }) {
  const { t } = useTranslation()
  return <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[status]}`}>{t(`desk.status.${status}`)}</span>
}

/** One week against the plan: what was done, and how it stands with the rest. */
export function AdherenceLine({ week, label }: { week: Adherence; label: string }) {
  const { t } = useTranslation()
  const { main, details } = adherenceText(week, t)
  return (
    <div>
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="font-semibold">{main}</p>
      {week.mode === 'calendar' && !!week.planned && <Segments done={week.done} total={week.planned} className="my-1.5" />}
      {details.length > 0 && <p className="text-sm text-muted">{details.join(' · ')}</p>}
    </div>
  )
}
