import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { useCoachReviews, useReceivedReviews, useReviewAction, useSaveReview, type CoachReview, type ReceivedReview } from './directoryApi'
import { ratingLabel } from './discovery'
import { StarPicker, Stars } from './Stars'

const day = (iso: string) => new Date(iso).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'long', year: 'numeric' })

/** Rating summary, reviews from confirmed clients and, for an eligible client, their own review. */
export function ReviewsSection({ coachId }: { coachId: string }) {
  const { t } = useTranslation()
  const page = useCoachReviews(coachId)
  if (page.isLoading) return null
  if (!page.data) return page.error ? <Card><FormError message={errorMessage(page.error)} /></Card> : null
  const { average, count, reviews, mine, can_review: canReview, review_available_from: from, review_after_days: days } = page.data
  const others = reviews.filter((r) => !r.mine)
  return (
    <Card title={t('coachSpace.reviews.title')}>
      <div className="flex items-center gap-2">
        {average != null ? <>
          <span className="text-2xl font-bold tabular-nums">{ratingLabel(average, getFormatLocale())}</span>
          <Stars value={average} size={18} />
          <span className="text-sm text-muted">{t('coachSpace.reviews.count', { count })}</span>
        </> : <span className="text-sm text-muted">{t('coachSpace.reviews.none')}</span>}
      </div>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><VerifiedIcon />{t('coachSpace.reviews.verifiedNote', { days })}</p>
      {(canReview || mine) && <OwnReview coachId={coachId} mine={mine} canReview={canReview} />}
      {!canReview && !mine && from && <p className="mt-3 rounded-xl bg-surface p-3 text-sm">{t('coachSpace.reviews.availableFrom', { date: day(from), days })}</p>}
      {others.length > 0 && <ul className="mt-3 flex flex-col divide-y divide-line">{others.map((r) => <ReviewItem key={r.id} review={r} />)}</ul>}
    </Card>
  )
}

/** A previously visited, now unavailable profile still permits removal of one's own review. */
export function PrivateReviewSection({ coachId }: { coachId: string }) {
  const { t } = useTranslation()
  const page = useCoachReviews(coachId)
  if (!page.data?.mine) return null
  return <Card title={t('coachSpace.reviews.yourReview')}><OwnReview coachId={coachId} mine={page.data.mine} canReview={false} /></Card>
}

export function VerifiedIcon() {
  return <svg aria-hidden className="size-4 shrink-0 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>
}

export function ReviewItem({ review }: { review: CoachReview }) {
  const { t } = useTranslation()
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Stars value={review.rating} size={14} />
        <span className="text-sm font-semibold">{review.author || t('coachSpace.reviews.anonymous')}</span>
        <span className="text-xs text-muted">{day(review.updated_at)}</span>
      </div>
      {review.verified && <p className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700"><VerifiedIcon />{t('coachSpace.reviews.verified')}</p>}
      {review.text && <p className="mt-1 whitespace-pre-wrap text-sm">{review.text}</p>}
      {review.reply && <div className="mt-2 rounded-xl bg-surface p-3 text-sm">
        <p className="text-xs font-semibold text-muted">{t('coachSpace.reviews.coachReply')}</p>
        <p className="whitespace-pre-wrap">{review.reply}</p>
      </div>}
    </li>
  )
}

function OwnReview({ coachId, mine, canReview }: { coachId: string; mine: CoachReview | null; canReview: boolean }) {
  const { t } = useTranslation()
  const save = useSaveReview(coachId)
  const [rating, setRating] = useState(mine?.rating ?? 0)
  const [text, setText] = useState(mine?.text ?? '')
  const [editing, setEditing] = useState(!mine)
  if (mine && !editing) {
    return (
      <div className="mt-3 rounded-xl bg-surface p-3">
        <p className="text-xs font-semibold text-muted">{t('coachSpace.reviews.yourReview')}</p>
        <Stars value={mine.rating} />
        {mine.text && <p className="mt-1 whitespace-pre-wrap text-sm">{mine.text}</p>}
        {mine.hidden && <p className="mt-1 text-xs text-danger">{t('coachSpace.reviews.hiddenByAdmin')}</p>}
        {mine.reply && <p className="mt-2 text-sm"><span className="font-semibold">{t('coachSpace.reviews.coachReply')}: </span>{mine.reply}</p>}
        <div className="mt-2 flex gap-2">
          {canReview && <Button type="button" size="sm" variant="secondary" onClick={() => { setRating(mine.rating); setText(mine.text); setEditing(true) }}>{t('coachSpace.reviews.edit')}</Button>}
          <Button type="button" size="sm" variant="ghost" className="text-danger" disabled={save.isPending}
            onClick={() => { if (window.confirm(t('coachSpace.reviews.deleteConfirm'))) save.mutate(null, { onSuccess: () => { setRating(0); setText(''); setEditing(true) } }) }}>
            {t('coachSpace.reviews.delete')}
          </Button>
        </div>
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </div>
    )
  }
  return (
    <form className="mt-3 flex flex-col gap-2 rounded-xl bg-surface p-3" onSubmit={(e) => {
      e.preventDefault()
      if (rating < 1) return
      save.mutate({ rating, text: text.trim() }, { onSuccess: () => setEditing(false) })
    }}>
      <p className="text-sm font-semibold">{t(mine ? 'coachSpace.reviews.editTitle' : 'coachSpace.reviews.writeTitle')}</p>
      <StarPicker value={rating} onChange={setRating} disabled={save.isPending} />
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3}
        aria-label={t('coachSpace.reviews.comment')} placeholder={t('coachSpace.reviews.commentPlaceholder')}
        className="app-input w-full rounded-xl border border-line bg-card px-3 py-2 text-base outline-none focus:border-brand" />
      <p className="text-xs text-muted">{t('coachSpace.reviews.publicHint')}</p>
      <FormError message={save.error ? errorMessage(save.error) : null} />
      <div className="flex gap-2">
        <Button disabled={save.isPending || rating < 1}>{save.isPending ? t('common.saving') : t('coachSpace.reviews.save')}</Button>
        {mine && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>{t('common.back')}</Button>}
      </div>
    </form>
  )
}

/** The coach's own reviews: answer publicly or report one; the review itself is never editable here. */
export function ReceivedReviews() {
  const { t } = useTranslation()
  const page = useReceivedReviews()
  if (!page.data?.reviews.length) return null
  return (
    <Card title={t('coachSpace.reviews.receivedTitle')}>
      {page.data.average != null && <p className="flex items-center gap-2 text-sm"><span className="text-lg font-bold tabular-nums">{ratingLabel(page.data.average, getFormatLocale())}</span><Stars value={page.data.average} />{t('coachSpace.reviews.count', { count: page.data.count })}</p>}
      <ul className="mt-2 flex flex-col divide-y divide-line">
        {page.data.reviews.map((review) => <ReceivedItem key={review.id} review={review} />)}
      </ul>
    </Card>
  )
}

function ReceivedItem({ review }: { review: ReceivedReview }) {
  const { t } = useTranslation()
  const action = useReviewAction()
  const [reply, setReply] = useState<string | null>(null)
  const [report, setReport] = useState<string | null>(null)
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2"><Stars value={review.rating} size={14} /><span className="text-sm font-semibold">{review.author || t('coachSpace.reviews.anonymous')}</span><span className="text-xs text-muted">{day(review.updated_at)}</span></div>
      {review.text && <p className="mt-1 whitespace-pre-wrap text-sm">{review.text}</p>}
      {review.hidden && <p className="mt-1 text-xs text-muted">{t('coachSpace.reviews.hiddenForCoach')}</p>}
      {review.reported_at && !review.hidden && <p className="mt-1 text-xs text-muted">{t('coachSpace.reviews.reported')}</p>}
      {reply === null ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {review.reply && <p className="w-full rounded-xl bg-surface p-2 text-sm"><span className="font-semibold">{t('coachSpace.reviews.yourReply')}: </span>{review.reply}</p>}
          <Button type="button" size="sm" variant="secondary" onClick={() => setReply(review.reply)}>{t(review.reply ? 'coachSpace.reviews.editReply' : 'coachSpace.reviews.reply')}</Button>
          {review.reply && <Button type="button" size="sm" variant="ghost" disabled={action.isPending} onClick={() => action.mutate({ id: review.id, reply: null })}>{t('coachSpace.reviews.deleteReply')}</Button>}
          {!review.reported_at && report === null && <Button type="button" size="sm" variant="ghost" className="text-danger" onClick={() => setReport('')}>{t('coachSpace.reviews.report')}</Button>}
        </div>
      ) : (
        <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) action.mutate({ id: review.id, reply: reply.trim() }, { onSuccess: () => setReply(null) }) }}>
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} maxLength={500} rows={3} aria-label={t('coachSpace.reviews.reply')} className="app-input w-full rounded-xl border border-line bg-card px-3 py-2 text-base" />
          <p className="text-xs text-muted">{t('coachSpace.reviews.replyPublic')}</p>
          <div className="flex gap-2"><Button size="sm" disabled={action.isPending || !reply.trim()}>{t('coachSpace.reviews.publishReply')}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setReply(null)}>{t('common.back')}</Button></div>
        </form>
      )}
      {report !== null && (
        <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (report.trim()) action.mutate({ id: review.id, report: report.trim() }, { onSuccess: () => setReport(null) }) }}>
          <textarea value={report} onChange={(e) => setReport(e.target.value)} maxLength={300} rows={2} aria-label={t('coachSpace.reviews.reportReason')} placeholder={t('coachSpace.reviews.reportReason')} className="app-input w-full rounded-xl border border-line bg-card px-3 py-2 text-base" />
          <p className="text-xs text-muted">{t('coachSpace.reviews.reportHint')}</p>
          <div className="flex gap-2"><Button size="sm" variant="danger" disabled={action.isPending || !report.trim()}>{t('coachSpace.reviews.sendReport')}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setReport(null)}>{t('common.back')}</Button></div>
        </form>
      )}
      <FormError message={action.error ? errorMessage(action.error) : null} />
    </li>
  )
}
