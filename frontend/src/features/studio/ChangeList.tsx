import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button } from '../../components/ui'
import { useChanges, type Change } from './api'
import { changeTime, changeValue } from './changeText'

/** The change log, newest first: of one item (with a way back to earlier values) or of everything. */
export function ChangeList({ objectId, onRevert, busy = false }: { objectId?: string; onRevert?: (change: Change) => void; busy?: boolean }) {
  const { t } = useTranslation()
  const log = useChanges(objectId)
  const rows = log.data?.pages.flatMap((page) => page.results) ?? []

  if (log.isLoading) return <p className="py-4 text-center text-muted">{t('common.loading')}</p>
  if (log.isError && !rows.length) {
    return (
      <div className="flex flex-col items-center gap-2 py-4 text-center">
        <p className="text-danger">{t('studio.loadFailed')}</p>
        <Button variant="secondary" size="sm" onClick={() => void log.refetch()}>{t('common.retry')}</Button>
      </div>
    )
  }
  if (!rows.length) return <p className="py-4 text-center text-muted">{t(objectId ? 'studio.noItemChanges' : 'studio.noChanges')}</p>
  return (
    <>
      <ul className="flex flex-col gap-3">
        {rows.map((change) => (
          <li key={change.id} className="rounded-2xl bg-card p-4 shadow-sm ring-1 ring-line/60">
            <p className="font-semibold">
              {t(`studio.action.${change.action}`)}
              {!objectId && (
                <>: <Link to={`/studio/${change.kind === 'food' ? 'namirnice' : 'vezbe'}/${change.object_id}`} state={{ from: '/studio/istorija' }} className="text-brand-dark underline">{change.name}</Link></>
              )}
            </p>
            <p className="text-sm text-muted">{change.editor ?? t('studio.deletedEditor')} · {changeTime(change.created_at)}</p>
            {change.changes.length > 0 && (
              <dl className="mt-2 flex flex-col gap-2 text-sm">
                {change.changes.map(({ field, before, after }) => (
                  <div key={field}>
                    <dt className="font-medium">{t(`studio.field.${field}`)}</dt>
                    <dd className="line-clamp-4 whitespace-pre-line text-muted line-through decoration-1 [overflow-wrap:anywhere]">
                      <span className="sr-only">{t('studio.before')}: </span>{changeValue(field, before)}
                    </dd>
                    <dd className="line-clamp-4 whitespace-pre-line [overflow-wrap:anywhere]">
                      <span className="sr-only">{t('studio.after')}: </span>{changeValue(field, after)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {onRevert && change.changes.length > 0 && (
              <Button type="button" variant="secondary" size="sm" className="mt-3" disabled={busy} onClick={() => onRevert(change)}>
                {t('studio.revert')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {log.hasNextPage && (
        <Button variant="secondary" disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
          {log.isFetchingNextPage ? t('common.loading') : t('studio.more')}
        </Button>
      )}
    </>
  )
}
