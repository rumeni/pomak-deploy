import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import type { Connection } from './api'
import { useCoachDashboard } from './api'
import { Avatar } from './Avatar'
import { coachPhotoPath } from './pictures'

const SHARED = ['share_measurements', 'share_nutrition', 'share_readiness'] as const

/** Workouts always; the rest only with their own consent. */
function sharedParts(connection: Connection) {
  const shared = SHARED.filter((key) => connection[key] === true)
  const hidden = SHARED.filter((key) => connection[key] !== true)
  return { shared: ['workouts', ...shared] as string[], hidden: hidden as string[] }
}

/** "Sees: workouts, measurements · Does not see: readiness" in a reader's words. */
export function SharedLine({ connection, who }: { connection: Connection; who: 'coach' | 'client' }) {
  const { t } = useTranslation()
  const { shared, hidden } = sharedParts(connection)
  const list = (keys: string[]) => keys.map((key) => t(`coach.shared.${key}`)).join(', ')
  return (
    <p className="text-sm">
      <span className="font-semibold">{t(who === 'coach' ? 'coach.shared.coachSees' : 'coach.shared.clientShares')}</span> {list(shared)}
      {hidden.length > 0 && <span className="text-muted"> · {t(who === 'coach' ? 'coach.shared.coachDoesNotSee' : 'coach.shared.clientDoesNotShare')} {list(hidden)}</span>}
    </p>
  )
}

/** Home: your coach, one tap from the conversation. With new messages it stands first (`place="top"`), otherwise last. */
export function CoachLine({ place }: { place: 'top' | 'bottom' }) {
  const { t } = useTranslation()
  const { data } = useCoachDashboard()
  if (data?.role !== 'client' || !data.connection) return null
  const name = data.coach?.name ?? data.connection.coach.name
  const unread = data.connection_unread_messages ?? data.unread_messages ?? 0
  if ((place === 'top') !== unread > 0) return null
  return (
    <Link to="/trener?odeljak=messages"
      className={`flex min-h-16 items-center gap-3 rounded-3xl bg-card px-4 py-2 ring-1 active:bg-brand-soft ${unread ? 'ring-2 ring-accent' : 'ring-line/60'}`}>
      <Avatar name={name} photo={data.coach ? coachPhotoPath(data.coach) : null} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold uppercase tracking-wide text-muted">{t('coach.myCoach')}</span>
        <span className="block truncate font-semibold">{name}</span>
      </span>
      {unread > 0
        ? <span className="shrink-0 rounded-full bg-accent px-3 py-1 text-sm font-bold text-white">{t('coach.newMessages', { count: unread })}</span>
        : <span className="shrink-0 text-sm font-semibold text-brand-dark">{t('coach.writeShort')} ›</span>}
    </Link>
  )
}
