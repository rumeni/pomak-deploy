import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { AvailabilityBadge } from './AvailabilityBadge'
import { CoachCardView } from './CoachCardView'
import { ReviewItem, VerifiedIcon } from './CoachReviews'
import { ratingLabel } from './discovery'
import { PriceList } from './PriceList'
import { ResultsSection } from './CoachResults'
import { usePublicCoach } from './publicApi'
import { isCoachId, publicPhotoPath, savePendingCoach } from './publicProfile'
import { ShareProfileButton } from './ShareProfile'
import { Stars } from './Stars'

/**
 * A coach's profile opened from a shared link without an account. Read only: asking the coach
 * needs an account, and the person comes back here after signing in (nothing is sent by itself).
 */
export function PublicCoachPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const navigate = useNavigate()
  const valid = isCoachId(id)
  const [search] = useSearchParams()
  const page = usePublicCoach(valid ? id : undefined, search.get('src'))
  const toAccount = (path: '/registracija' | '/prijava') => {
    if (valid) savePendingCoach(id)
    navigate(path)
  }

  // Background revalidation must not unmount an already loaded profile or its share sheet.
  // The error branch still removes the profile immediately if revalidation fails (including 404).
  if (valid && !page.data && (page.isLoading || page.isFetching)) return <LoadingScreen />
  if (!valid || !page.data || page.isError || page.fetchStatus === 'paused') {
    const gone = !valid || (page.error as { response?: { status?: number } } | null)?.response?.status === 404
    return (
      <div className="min-h-full">
        <ScreenHeader title="POMAK" onBack={() => navigate('/prijava')} />
        <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
          <Card>
            <p className="text-base font-semibold">{gone ? t('coachSpace.publicProfile.goneTitle') : t('coachSpace.publicProfile.errorTitle')}</p>
            {gone ? <p className="mt-1 text-sm text-muted">{t('coachSpace.publicProfile.goneText')}</p> : <FormError message={errorMessage(page.error)} />}
            {!gone && <Button variant="secondary" className="mt-3 w-full" onClick={() => void page.refetch()}>{t('common.retry')}</Button>}
            <Button className="mt-3 w-full" onClick={() => navigate('/prijava')}>{t('coachSpace.publicProfile.toApp')}</Button>
          </Card>
        </div>
      </div>
    )
  }

  const { coach, services, reviews } = page.data
  const average = coach.rating?.average
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={coach.name} onBack={() => navigate('/prijava')} action={<ShareProfileButton coachId={coach.id} name={coach.name} />} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <Card>
          <CoachCardView coach={coach} photoPath={publicPhotoPath(coach)} />
          <AvailabilityBadge coach={coach} withNote className="mt-3" />
          <p className="mt-3 text-xs text-muted">{t('coachSpace.directory.addressLater')}</p>
        </Card>
        <PriceList services={services} />
        <ResultsSection results={page.data.results} signedIn={false} />
        <Card title={t('coachSpace.reviews.title')}>
          <div className="flex items-center gap-2">
            {average != null ? <>
              <span className="font-display text-4xl leading-none tabular-nums">{ratingLabel(average, getFormatLocale())}</span>
              <Stars value={average} size={18} />
              <span className="text-sm text-muted">{t('coachSpace.reviews.count', { count: coach.rating!.count })}</span>
            </> : <span className="text-sm text-muted">{t('coachSpace.reviews.none')}</span>}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><VerifiedIcon />{t('coachSpace.publicProfile.reviewsNote')}</p>
          {reviews.length > 0 && (
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {reviews.map((r, i) => <ReviewItem key={i} review={{ ...r, id: String(i), author: '', mine: false }} />)}
            </ul>
          )}
        </Card>
        <Card title={t('coachSpace.publicProfile.askTitle', { name: coach.name })}>
          <p className="text-sm">{t('coachSpace.publicProfile.askText')}</p>
          <div className="mt-3 flex flex-col gap-2">
            <Button onClick={() => toAccount('/registracija')}>{t('coachSpace.publicProfile.signUp')}</Button>
            <Button variant="secondary" onClick={() => toAccount('/prijava')}>{t('coachSpace.publicProfile.logIn')}</Button>
          </div>
          <p className="mt-3 text-xs text-muted">{t('coachSpace.publicProfile.noAutoConnect')}</p>
        </Card>
      </div>
    </div>
  )
}
