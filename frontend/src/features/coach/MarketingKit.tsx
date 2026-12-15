import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { saveFile } from '../../lib/saveFile'
import { webOrigin } from '../../lib/share'
import { getFormatLocale } from '../../lib/format'
import { ratingLabel } from './discovery'
import { renderMarketing, type MarketingData, type MarketingKind } from './marketingImage'
import { usePicture } from './pictures'
import { usePublicCoach } from './publicApi'
import { startingCategory, startingText } from './pricing'
import { publicPhotoPath, publicProfileUrl } from './publicProfile'
import { initials } from './workspace'

/** "Materijal za reklamu": a story for Instagram and a poster for the gym, made on the phone. */
export function MarketingKitButton({ coachId }: { coachId: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" className="w-full" onClick={() => setOpen(true)}>{t('coachSpace.marketing.open')}</Button>
      {open && <MarketingKitSheet coachId={coachId} onClose={() => setOpen(false)} />}
    </>
  )
}

function MarketingKitSheet({ coachId, onClose }: { coachId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<MarketingKind>('story')
  // Exactly what anyone sees without an account (e.g. never an email in place of a missing name).
  // "preview": the coach's own look does not count as a view in his statistics.
  const page = usePublicCoach(coachId, 'preview')
  const coach = page.data?.coach
  const photo = usePicture(coach ? publicPhotoPath(coach) : null)
  const [image, setImage] = useState<{ kind: MarketingKind; blob: Blob; url: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const photoReady = !coach?.photo || photo.isFetched

  useEffect(() => {
    if (!coach || !photoReady) return
    let cancelled = false
    const services = page.data?.services ?? []
    const offer = services.find((s) => s.intro_offer)?.intro_offer ?? null
    const data: MarketingData = {
      name: coach.name,
      initials: initials(coach.name),
      photo: photo.data ?? null,
      specialties: coach.specialties.slice(0, 3).map((s) => t(`coachSpace.specialty.${s}`)),
      place: [coach.gym_name, coach.city].filter(Boolean).join(', '),
      price: startingText(coach.pricing, t, getFormatLocale()),
      priceLabel: startingCategory(coach.pricing, t),
      rating: coach.rating?.average != null
        ? `${ratingLabel(coach.rating.average, getFormatLocale())} · ${t('coachSpace.reviews.count', { count: coach.rating.count })}` : null,
      offer,
      // The poster's code counts its visits as QR; the story's as a shared link.
      url: `${publicProfileUrl(webOrigin(), coachId)}${kind === 'poster' ? '/qr' : ''}`,
      headline: t(kind === 'story' ? 'coachSpace.marketing.headlineStory' : 'coachSpace.marketing.headlinePoster'),
      scan: t('coachSpace.marketing.scan'),
    }
    renderMarketing(kind, data)
      .then((blob) => { if (!cancelled) setImage({ kind, blob, url: URL.createObjectURL(blob) }) })
      .catch(() => { if (!cancelled) setError(t('coachSpace.marketing.failed')) })
    return () => { cancelled = true }
  }, [coach, coachId, kind, page.data?.services, photo.data, photoReady, t])

  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url) }, [image])

  const shown = image?.kind === kind ? image : null
  const filename = `pomak-${kind === 'story' ? 'story' : 'poster'}.png`
  const save = async () => {
    if (!shown) return
    try {
      await saveFile(shown.blob, filename, t('coachSpace.marketing.title'))
    } catch {
      setError(t('coachSpace.marketing.failed'))
    }
  }

  return (
    <BottomSheet label={t('coachSpace.marketing.title')} title={t('coachSpace.marketing.title')} onClose={onClose}>
      <p className="mt-1 text-sm text-muted">{t('coachSpace.marketing.intro')}</p>
      <div role="tablist" aria-label={t('coachSpace.marketing.title')} className="mt-3 grid grid-cols-2 gap-1.5">
        {(['story', 'poster'] as MarketingKind[]).map((value) => (
          <button key={value} type="button" role="tab" aria-selected={kind === value} onClick={() => { setKind(value); setError(null) }}
            className={`min-h-10 rounded-full border text-sm font-semibold ${kind === value ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
            {t(`coachSpace.marketing.kind_${value}`)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">{t(`coachSpace.marketing.hint_${kind}`)}</p>
      <div className="mt-3 flex justify-center">
        {shown ? (
          <img src={shown.url} alt={t(`coachSpace.marketing.preview_${kind}`)}
            className="max-h-[52vh] w-auto rounded-2xl shadow-md ring-1 ring-line" />
        ) : (
          <div aria-busy="true" aria-label={t('common.loading')}
            className={`animate-pulse rounded-2xl bg-card motion-reduce:animate-none ${kind === 'story' ? 'aspect-[9/16]' : 'aspect-[1240/1754]'} h-[52vh] max-w-full`} />
        )}
      </div>
      <FormError message={error ?? (page.error ? t('coachSpace.marketing.notListed') : null)} />
      <Button className="mt-3 w-full" disabled={!shown} onClick={() => void save()}>{t('coachSpace.marketing.save')}</Button>
      <p className="mt-2 text-center text-xs text-muted">{t('coachSpace.marketing.privacy')}</p>
    </BottomSheet>
  )
}
