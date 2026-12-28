import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatShortDate, toISODate } from '../../lib/format'
import { useReportDirty } from '../../lib/useUnsavedWarning'
import { uuid } from '../../lib/uuid'
import { isCollaborationChanged } from './access'
import { useReviewWeek } from './deskApi'

const area = 'w-full rounded-2xl border border-line bg-card p-3 outline-none focus:border-brand'

/**
 * The coach marks the week as reviewed, with a comment (an ordinary message about the week) and
 * what was agreed for the next one. The client's own answers cannot be changed here.
 */
export function WeekFeedbackForm({ clientId, monday, connectionId, feedback, onDirty }: {
  clientId: string
  monday: string
  connectionId: string
  feedback: { reviewed_at: string; next_steps: string } | null
  onDirty: (dirty: boolean) => void
}) {
  const { t } = useTranslation()
  const review = useReviewWeek(clientId, monday)
  // One ID per wording: a retry after a lost answer never sends it twice, another text is another message.
  const [comment, setComment] = useState(() => ({ id: uuid(), text: '' }))
  const [steps, setSteps] = useState(feedback?.next_steps ?? '')
  const text = comment.text.trim()
  useReportDirty(!!text || steps.trim() !== (feedback?.next_steps ?? ''), onDirty)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    review.mutate(
      { connection_id: connectionId, next_steps: steps.trim(), ...(text ? { message_id: comment.id, comment: text } : {}) },
      { onSuccess: () => setComment({ id: uuid(), text: '' }) },
    )
  }
  return (
    <Card title={t('desk.feedback.title')}>
      {feedback && <p className="mb-3 text-sm text-muted">✓ {t('desk.feedback.reviewedOn', { date: formatShortDate(toISODate(new Date(feedback.reviewed_at))) })}</p>}
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="week-comment" className="text-sm font-medium">{t('desk.feedback.comment')} ({t('common.optional')})</label>
          <textarea id="week-comment" rows={2} maxLength={800} value={comment.text} onChange={(e) => setComment({ id: uuid(), text: e.target.value })} className={area} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="week-steps" className="text-sm font-medium">{t('desk.feedback.nextSteps')} ({t('common.optional')})</label>
          <textarea id="week-steps" rows={2} maxLength={600} value={steps} onChange={(e) => setSteps(e.target.value)} className={area} />
        </div>
        <p className="text-xs text-muted">{t('desk.feedback.hint')}</p>
        <FormError message={isCollaborationChanged(review.error) ? t('coachSpace.collaborationChanged') : review.error ? errorMessage(review.error) : null} />
        <Button disabled={review.isPending || (!!feedback && !text && steps.trim() === feedback.next_steps)}>
          {review.isPending ? t('common.saving') : t(feedback ? 'desk.feedback.update' : 'desk.feedback.mark')}
        </Button>
      </form>
    </Card>
  )
}
