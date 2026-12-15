import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatShortDate, getFormatLocale } from '../../lib/format'
import { usePictureUrl } from './pictures'
import {
  pctLabel, resultChange, resultPhotoPath, useFeatureResult, useMyConsent, useReceivedResults, useSaveConsent, useWithdrawConsent,
  type CoachResult, type CoachResults, type ResultKind,
} from './resultsApi'

function ResultPhoto({ id, which, label, version }: { id: string; which: 'before' | 'after'; label: string; version?: number }) {
  const { url } = usePictureUrl(resultPhotoPath(id, which, version))
  return (
    <figure className="flex-1">
      {url ? <img src={url} alt={label} className="aspect-[3/4] w-full rounded-xl object-cover" />
        : <div aria-hidden className="aspect-[3/4] w-full animate-pulse rounded-xl bg-surface motion-reduce:animate-none" />}
      <figcaption className="mt-1 text-center text-xs text-muted">{label}</figcaption>
    </figure>
  )
}

function ResultCard({ result }: { result: CoachResult }) {
  const { t } = useTranslation()
  return (
    <li className="rounded-2xl bg-surface p-3">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-2xl font-bold tabular-nums">{resultChange(result.change, result.unit, getFormatLocale())}</span>
        <span className="text-sm text-muted">{t(`coachSpace.results.kind_${result.kind}`)} · {t('coachSpace.results.weeks', { count: result.weeks })}</span>
      </p>
      <p className="text-sm">{result.name ?? t('coachSpace.results.anonymous')}</p>
      {result.photos && (
        <div className="mt-2 flex gap-2">
          <ResultPhoto id={result.id} which="before" version={result.version} label={t('coachSpace.results.before')} />
          <ResultPhoto id={result.id} which="after" version={result.version} label={t('coachSpace.results.after')} />
        </div>
      )}
    </li>
  )
}

/** On a coach's profile: results his clients chose to share. Nothing when there are none. */
export function ResultsSection({ results, signedIn }: { results?: CoachResults; signedIn: boolean }) {
  const { t } = useTranslation()
  const spread = (results?.distributions ?? []).filter((d) => d.service === null)
  if (!results || (!results.items.length && !spread.length)) return null
  return (
    <Card title={t('coachSpace.results.title')}>
      {spread.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {spread.map((d) => (
            <li key={`${d.goal}-${d.weeks_min}`} className="rounded-2xl bg-brand-soft p-3 text-sm text-brand-dark">
              <span className="block font-semibold">
                {t(`coachSpace.results.goal_${d.goal}`)} · {t('coachSpace.results.lengthRange', { min: d.weeks_min, max: d.weeks_max })} · {t('coachSpace.results.clients', { count: d.count })}
              </span>
              {t('coachSpace.results.spread', { low: pctLabel(d.low_pct, getFormatLocale()), high: pctLabel(d.high_pct, getFormatLocale()), weeks: d.weeks, median: pctLabel(d.median_pct, getFormatLocale()) })}
            </li>
          ))}
        </ul>
      )}
      {results.items.length > 0 && <ul className="flex flex-col gap-2">{results.items.map((r) => <ResultCard key={r.id} result={r} />)}</ul>}
      <p className="mt-3 text-xs text-muted">{t(signedIn ? 'coachSpace.results.note' : 'coachSpace.results.noteSignedOut')} {spread.length > 0 && t('coachSpace.results.bias')}</p>
    </Card>
  )
}

/** In the client's sharing tab: the way to share (or change) his result on the coach's profile. */
export function ShareResultCard({ coachId }: { coachId: string }) {
  const { t } = useTranslation()
  const page = useMyConsent(coachId)
  if (!page.data) return null
  const { consent, eligible } = page.data
  return (
    <Card>
      <p className="font-semibold">{t('coachSpace.results.shareTitle')}</p>
      <p className="mt-1 text-sm text-muted">
        {consent ? t(consent.featured ? 'coachSpace.results.sharedFeatured' : 'coachSpace.results.sharedWaiting')
          : eligible ? t('coachSpace.results.shareText') : t('coachSpace.results.notYet')}
      </p>
      {(eligible || consent) && (
        <Link to={`/trener/rezultat?trener=${coachId}`} className="app-button mt-3 flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-3 text-sm font-semibold text-ink">
          {consent ? t('coachSpace.results.manage') : t('coachSpace.results.share')}
        </Link>
      )}
    </Card>
  )
}

/** The client chooses what to share: which measurement, his first name, and pictures; or withdraws. */
export function ShareResultPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const coachId = params.get('trener') ?? ''
  const page = useMyConsent(coachId || undefined)
  const back = () => navigate('/trener?odeljak=sharing')
  if (page.isLoading) return <LoadingScreen />
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('coachSpace.results.shareTitle')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        {!page.data ? <Card><FormError message={errorMessage(page.error)} /></Card>
          : !page.data.eligible && !page.data.consent ? <Card><p className="text-sm">{t('coachSpace.results.notYet')}</p></Card>
            : <ConsentForm key={page.data.consent?.id ?? 'new'} coachId={coachId} data={page.data} onDone={back} />}
      </div>
    </div>
  )
}

function ConsentForm({ coachId, data, onDone }: { coachId: string; data: NonNullable<ReturnType<typeof useMyConsent>['data']>; onDone: () => void }) {
  const { t } = useTranslation()
  const save = useSaveConsent(coachId)
  const withdraw = useWithdrawConsent(coachId)
  const consent = data.consent
  const [kind, setKind] = useState<ResultKind | null>(consent?.kind ?? data.options[0]?.kind ?? null)
  const [showName, setShowName] = useState(consent?.show_name ?? false)
  const [before, setBefore] = useState<string | null>(consent?.before_photo ?? null)
  const [after, setAfter] = useState<string | null>(consent?.after_photo ?? null)
  const option = data.options.find((o) => o.kind === kind)
  const locale = getFormatLocale()
  const photosChosen = (before === null) === (after === null)

  return (
    <>
      <Card>
        <p className="text-sm">{t('coachSpace.results.explain')}</p>
        {data.options.length === 0 ? <p className="mt-3 text-sm text-muted">{t('coachSpace.results.noMeasurements')}</p> : (
          <div role="radiogroup" aria-label={t('coachSpace.results.which')} className="mt-3 flex flex-col gap-2">
            {data.options.map((o) => (
              <button key={o.kind} type="button" role="radio" aria-checked={kind === o.kind} onClick={() => setKind(o.kind)}
                className={`rounded-2xl border p-3 text-left ${kind === o.kind ? 'border-brand bg-brand-soft' : 'border-line bg-card'}`}>
                <span className="block text-sm text-muted">{t(`coachSpace.results.kind_${o.kind}`)}</span>
                <span className="block font-display text-xl font-bold tabular-nums">{resultChange(o.change, o.unit, locale)}</span>
                <span className="block text-xs text-muted">{t('coachSpace.results.span', { from: formatShortDate(o.start_date), to: formatShortDate(o.end_date) })}</span>
              </button>
            ))}
          </div>
        )}
      </Card>

      {option && (
        <Card>
          <label className="flex min-h-11 items-center justify-between gap-3">
            <span>
              <span className="block font-semibold">{t('coachSpace.results.showName')}</span>
              <span className="block text-sm text-muted">{t('coachSpace.results.showNameText')}</span>
            </span>
            <input type="checkbox" className="size-6 accent-[var(--color-accent)]" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
          </label>
          <p className="mt-4 font-semibold">{t('coachSpace.results.photos')}</p>
          <p className="text-sm text-muted">{t('coachSpace.results.photosText')}</p>
          {data.photos.length < 2 ? <p className="mt-2 text-sm text-muted">{t('coachSpace.results.noPhotos')}</p> : (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(['before', 'after'] as const).map((which) => (
                <label key={which} className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">{t(`coachSpace.results.${which}`)}</span>
                  <select className="app-input min-h-11 rounded-xl border border-line bg-card px-2" value={(which === 'before' ? before : after) ?? ''}
                    onChange={(e) => (which === 'before' ? setBefore : setAfter)(e.target.value || null)}>
                    <option value="">{t('coachSpace.results.noPhoto')}</option>
                    {data.photos.map((p) => <option key={p.id} value={p.id}>{formatShortDate(p.taken_on)} · {t(`photos.pose_${p.pose}`)}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}
          {!photosChosen && <p className="mt-2 text-sm text-danger">{t('coachSpace.results.bothPhotos')}</p>}
        </Card>
      )}

      <Card>
        <p className="text-sm">{t('coachSpace.results.whoSees')}</p>
        <FormError message={save.error ? errorMessage(save.error) : withdraw.error ? errorMessage(withdraw.error) : null} />
        {!data.eligible && <p className="mt-2 text-sm text-muted">{t('coachSpace.results.onlyWithdraw')}</p>}
        {option && data.eligible && (
          <Button className="mt-3 w-full" disabled={save.isPending || !photosChosen}
            onClick={() => save.mutate({ kind: option.kind, show_name: showName, before_photo: before, after_photo: after }, { onSuccess: onDone })}>
            {save.isPending ? t('common.saving') : consent ? t('common.save') : t('coachSpace.results.agree')}
          </Button>
        )}
        {consent && (
          <Button variant="ghost" className="mt-2 w-full text-danger" disabled={withdraw.isPending}
            onClick={() => { if (window.confirm(t('coachSpace.results.withdrawConfirm'))) withdraw.mutate(undefined, { onSuccess: onDone }) }}>
            {t('coachSpace.results.withdraw')}
          </Button>
        )}
      </Card>
    </>
  )
}

/** In the coach's profile: the results clients shared with him; he chooses which ones show. */
export function ReceivedResultsCard() {
  const { t } = useTranslation()
  const received = useReceivedResults()
  const feature = useFeatureResult()
  const data = received.data
  if (!data) return null
  const featured = data.items.filter((i) => i.featured).length
  return (
    <Card title={t('coachSpace.results.receivedTitle')}>
      {data.items.length === 0 ? <p className="text-sm text-muted">{t('coachSpace.results.receivedEmpty')}</p> : (
        <ul className="flex flex-col gap-2">
          {data.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3">
              <span className="min-w-0">
                <span className="block font-semibold">{item.client ?? t('coachSpace.results.anonymous')}</span>
                <span className="block text-sm text-muted">
                  {resultChange(item.change, item.unit, getFormatLocale())} · {t('coachSpace.results.weeks', { count: item.weeks })}
                  {item.photos ? ` · ${t('coachSpace.results.withPhotos')}` : ''}{item.show_name ? '' : ` · ${t('coachSpace.results.anonymous')}`}
                </span>
              </span>
              <label className="flex shrink-0 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="size-6 accent-[var(--color-accent)]" checked={item.featured}
                  disabled={feature.isPending || (!item.featured && featured >= data.max_featured)}
                  onChange={(e) => feature.mutate({ id: item.id, featured: e.target.checked })} />
                {t('coachSpace.results.feature')}
              </label>
            </li>
          ))}
        </ul>
      )}
      <FormError message={feature.error ? errorMessage(feature.error) : null} />
      <p className="mt-3 text-xs text-muted">{t('coachSpace.results.receivedNote', { max: data.max_featured })}</p>
    </Card>
  )
}
