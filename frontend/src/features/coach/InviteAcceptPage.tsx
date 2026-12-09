import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { Button, Card, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { Avatar } from './Avatar'
import { useConnectCoach, useInvitePreview, type InvitePreview, type Sharing } from './api'
import { ratingLabel } from './discovery'
import { inviteProblem, type Problem } from './inviteState'
import { coachPhotoPath } from './pictures'
import { SharingOptions } from './SharingOptions'
import { Stars } from './Stars'
import { normalizeInviteCode, peekPendingInvite, takePendingInvite } from './workspace'

const NO_SHARING: Sharing = { share_measurements: false, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false }

/**
 * /povezi/CODE for a signed-in client, whichever way the code came (QR code, link, typed):
 * who invites → explicit confirmation → connected. Opening it never connects by itself.
 */
export function InviteAcceptPage() {
  const { code: raw } = useParams()
  const code = normalizeInviteCode(raw ?? '')
  // Router reuses this page for new deep links. Key the whole flow, including consents
  // and mutation state, to the normalized invitation rather than the route component.
  return <InviteAcceptance key={code ?? 'invalid'} code={code} />
}

function InviteAcceptance({ code }: { code: string | null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const preview = useInvitePreview(code)
  const connect = useConnectCoach()
  const [sharing, setSharing] = useState<Sharing>(NO_SHARING)

  // This invitation is being handled now: it must not reopen after the next login.
  useEffect(() => {
    if (code && peekPendingInvite() === code) takePendingInvite()
  }, [code])

  const back = () => navigate('/trener', { replace: true })
  let body
  if (!code) {
    body = <ProblemCard problem="invalid" />
  } else if (connect.isSuccess) {
    body = <Connected name={connect.data.coach.name} />
  } else if (preview.isLoading) {
    body = <PreviewSkeleton />
  } else if (preview.isError) {
    const problem = inviteProblem(preview.error)
    body = <ProblemCard problem={problem} message={problem === 'other' || problem === 'throttled' ? errorMessage(preview.error) : null} onRetry={() => void preview.refetch()} />
  } else if (preview.data?.already_connected) {
    body = <ProblemCard problem="already_connected" name={preview.data.coach.name} />
  } else if (preview.data?.current_coach) {
    body = <ProblemCard problem="has_coach" name={preview.data.current_coach.name} />
  } else if (preview.data) {
    const failed = connect.isError ? inviteProblem(connect.error) : null
    body = failed && failed !== 'other'
      ? <ProblemCard problem={failed} name={preview.data.coach.name} message={failed === 'throttled' ? errorMessage(connect.error) : null} />
      : (
        <Confirm
          preview={preview.data}
          sharing={sharing}
          onSharing={setSharing}
          pending={connect.isPending}
          error={connect.isError ? errorMessage(connect.error) : null}
          onConfirm={() => connect.mutate({ code, ...sharing })}
          onDecline={back}
        />
      )
  }

  return (
    <>
      <ScreenHeader title={t('coachSpace.join.title')} onBack={back} />
      <div className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 pb-10">{body}</div>
    </>
  )
}

function PreviewSkeleton() {
  const { t } = useTranslation()
  return (
    <Card>
      <div className="flex animate-pulse items-center gap-3" aria-hidden>
        <span className="size-16 rounded-full bg-line" />
        <span className="flex flex-1 flex-col gap-2"><span className="h-5 w-2/3 rounded bg-line" /><span className="h-4 w-1/2 rounded bg-line" /></span>
      </div>
      <p role="status" className="mt-4 text-sm text-muted">{t('coachSpace.join.checking')}</p>
    </Card>
  )
}

function Confirm({ preview, sharing, onSharing, pending, error, onConfirm, onDecline }: {
  preview: InvitePreview
  sharing: Sharing
  onSharing: (value: Sharing) => void
  pending: boolean
  error: string | null
  onConfirm: () => void
  onDecline: () => void
}) {
  const { t } = useTranslation()
  const { coach } = preview
  const rating = coach.rating
  const facts = [
    coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : null,
    coach.work_mode ? t(`coachSpace.workMode.${coach.work_mode}`) : null,
    coach.city || null,
  ].filter(Boolean)
  const shared = (Object.keys(NO_SHARING) as (keyof Sharing)[]).filter((key) => sharing[key]).length
  return (
    <>
      <section className="app-card flex flex-col items-center gap-3 !p-6 text-center" aria-labelledby="join-coach-name">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">{t('coachSpace.join.invitedBy')}</p>
        <Avatar name={coach.name || '?'} size="lg" photo={coachPhotoPath(coach)} />
        <h2 id="join-coach-name" className="text-2xl font-bold">{coach.name}</h2>
        {rating?.average != null ? (
          <p className="flex items-center gap-1.5 text-sm">
            <Stars value={rating.average} size={16} />
            <span className="font-semibold tabular-nums">{ratingLabel(rating.average, getFormatLocale())}</span>
            <span className="text-muted">· {t('coachSpace.reviews.count', { count: rating.count })}</span>
          </p>
        ) : <p className="text-sm text-muted">{t('coachSpace.reviews.none')}</p>}
        {facts.length > 0 && <p className="text-sm text-muted">{facts.join(' · ')}</p>}
        {coach.specialties.length > 0 && (
          <ul className="flex flex-wrap justify-center gap-1.5" aria-label={t('coachSpace.profile.specialties')}>
            {coach.specialties.map((s) => <li key={s} className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-dark">{t(`coachSpace.specialty.${s}`)}</li>)}
          </ul>
        )}
        {coach.bio && <p className="line-clamp-4 whitespace-pre-wrap text-left text-sm">{coach.bio}</p>}
      </section>

      <details className="app-card group !p-0">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
          <span>
            <span className="block font-semibold">{t('coachSpace.join.sharingTitle')}</span>
            <span className="block text-sm text-muted">{shared ? t('coachSpace.join.sharingSome', { count: shared }) : t('coachSpace.join.sharingNone')}</span>
          </span>
          <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
        </summary>
        <div className="px-3 pb-3"><SharingOptions values={sharing} onChange={onSharing} /></div>
      </details>

      {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
      <Button className="w-full" disabled={pending} onClick={onConfirm}>
        {pending ? t('coachSpace.join.connecting') : t('coachSpace.join.confirm')}
      </Button>
      <Button variant="ghost" className="w-full" disabled={pending} onClick={onDecline}>{t('coachSpace.join.decline')}</Button>
      <p className="text-center text-xs text-muted">{t('coachSpace.join.confirmHint')}</p>
    </>
  )
}

function Connected({ name }: { name: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <section className="app-card flex flex-col items-center gap-3 !p-8 text-center" role="status" aria-live="polite">
      <span className="join-success-mark flex size-20 items-center justify-center rounded-full bg-accent text-white" aria-hidden>
        <svg viewBox="0 0 24 24" className="size-10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5L20 7" /></svg>
      </span>
      <h2 className="text-2xl font-bold">{t('coachSpace.join.successTitle')}</h2>
      <p className="text-muted">{t('coachSpace.join.successText', { name })}</p>
      <Button className="mt-2 w-full" onClick={() => navigate('/trener', { replace: true })}>{t('coachSpace.join.toCoach')}</Button>
    </section>
  )
}

/** Every way an invitation can fail, with what to do next. */
function ProblemCard({ problem, name, message, onRetry }: { problem: Problem; name?: string; message?: string | null; onRetry?: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const go = (to: string) => navigate(to, { replace: true })
  const tryAnother = problem === 'invalid' || problem === 'expired' || problem === 'used' || problem === 'revoked'
  return (
    <section className="app-card flex flex-col gap-3 !p-6" role="alert">
      <h2 className="text-xl font-bold">{t(`coachSpace.join.problem_${problem}`)}</h2>
      <p className="text-muted">{message ?? t(`coachSpace.join.problem_${problem}Text`, { name: name ?? '' })}</p>
      <div className="mt-1 flex flex-col gap-2">
        {tryAnother && (
          <>
            <Button onClick={() => go('/trener?povezi=skener')}>{t('coachSpace.join.scanAgain')}</Button>
            <Button variant="secondary" onClick={() => go('/trener?povezi=kod')}>{t('coachSpace.join.typeOther')}</Button>
          </>
        )}
        {problem === 'other' && onRetry && <Button onClick={onRetry}>{t('common.retry')}</Button>}
        {(problem === 'already_connected' || problem === 'has_coach' || problem === 'throttled' || problem === 'other') && (
          <Button variant="secondary" onClick={() => go('/trener')}>{t('coachSpace.join.toCoach')}</Button>
        )}
      </div>
    </section>
  )
}
