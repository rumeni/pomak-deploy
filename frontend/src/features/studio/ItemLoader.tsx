import axios from 'axios'
import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useBackTo } from '../../lib/backNavigation'
import { uuid } from '../../lib/uuid'
import { useItemAction, useSaveItem, useStudioItem, type ItemAction, type ItemOf, type Kind, type SaveRequest } from './api'

export interface Editor<K extends Kind> {
  kind: K
  /** Undefined while a new item is being written. */
  item: ItemOf[K] | undefined
  busy: boolean
  error: string | null
  /** Somebody else saved the item first: the form has to be loaded again. */
  conflict: boolean
  back: () => void
  reload: () => void
  save: (body: SaveRequest<K>['body'], publish: boolean) => void
  act: (action: ItemAction) => void
}

/**
 * Loads an item for editing and keeps what must outlive one version of the form: saving, the
 * confirmation message and undo. Every saved version starts a fresh form (`key`).
 */
export function ItemLoader<K extends Kind>({ kind, children }: { kind: K; children: (editor: Editor<K>) => ReactNode }) {
  const { t } = useTranslation()
  const params = useParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const id = params.id === 'nova' ? undefined : params.id
  const base = kind === 'food' ? '/studio/namirnice' : '/studio/vezbe'
  const back = useBackTo((state as { from?: string } | null)?.from ?? base)
  // One ID for every attempt to save this new item, so a lost response cannot make two of it.
  const [newId] = useState(uuid)
  const query = useStudioItem(kind, id)
  const save = useSaveItem(kind)
  const action = useItemAction(kind, id)
  const [done, setDone] = useState<string | null>(null)
  const dismiss = useCallback(() => setDone(null), [])

  if (id && query.isLoading) return <LoadingScreen />
  if (id && !query.data) {
    const missing = axios.isAxiosError(query.error) && query.error.response?.status === 404
    return (
      <>
        <ScreenHeader title={t('studio.title')} onBack={back} />
        <div className="flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-danger">{t(missing ? 'studio.notFound' : 'studio.loadFailed')}</p>
          {!missing && <button type="button" onClick={() => void query.refetch()} className="min-h-11 rounded-xl px-4 font-semibold text-brand-dark underline">{t('common.retry')}</button>}
        </div>
      </>
    )
  }

  const item = id ? query.data : undefined
  const cause = save.error ?? action.error
  const start = () => { save.reset(); action.reset(); setDone(null) }
  const act = (request: ItemAction) => {
    start()
    action.mutate(request, { onSuccess: () => setDone(request.name) })
  }
  const editor: Editor<K> = {
    kind, item, back, act,
    busy: save.isPending || action.isPending || query.isFetching,
    error: cause ? errorMessage(cause) : null,
    conflict: axios.isAxiosError(cause) && cause.response?.status === 409,
    reload: () => { start(); void query.refetch() },
    save: (body, publish) => {
      start()
      save.mutate({ id: id ?? newId, revision: item?.revision, publish, body }, {
        onSuccess: (saved) => {
          setDone(publish ? 'publish' : saved.status === 'draft' ? 'draft' : 'update')
          if (!id) navigate(`${base}/${saved.id}`, { replace: true, state })
        },
      })
    },
  }
  return (
    <>
      <Fragment key={item ? item.id + item.revision : 'new'}>{children(editor)}</Fragment>
      {done && (
        <ActionFeedback
          floating message={t(`studio.done.${done}`)} onDismiss={dismiss}
          action={done === 'archive' ? { label: t('studio.undo'), disabled: action.isPending, onClick: () => act({ name: 'restore' }) } : undefined}
        />
      )}
    </>
  )
}
