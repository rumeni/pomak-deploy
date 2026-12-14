import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, FormError as ErrorText, ScreenHeader } from '../../components/ui'
import { useUnsavedWarning } from '../../lib/useUnsavedWarning'
import type { Kind, SaveRequest } from './api'
import { ChangeList } from './ChangeList'
import { changeTime } from './changeText'
import { FormError } from './formError'
import type { Editor } from './ItemLoader'

/** Around the fields of a food or an exercise: header, status, saving, hiding and the change log. */
export function EditorShell<K extends Kind>({ editor, title, draftOf, toBody, archiveBlocked, children }: {
  editor: Editor<K>
  title: string
  /** Everything typed so far, to notice unsaved changes. */
  draftOf: unknown
  toBody: () => SaveRequest<K>['body']
  /** Why this item cannot be hidden, if so. */
  archiveBlocked?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const { item, busy } = editor
  const fingerprint = JSON.stringify(draftOf)
  const [initial] = useState(fingerprint)
  const dirty = fingerprint !== initial
  const confirmLeave = useUnsavedWarning(dirty)
  const [inputError, setInputError] = useState<string | null>(null)
  const draft = !item || item.status === 'draft'
  const unverified = !!item && 'verified' in item && !item.verified

  const submit = (publish: boolean) => {
    setInputError(null)
    try {
      editor.save(toBody(), publish)
    } catch (error) {
      if (!(error instanceof FormError)) throw error
      setInputError(error.message)
    }
  }
  // Enter in a field saves without showing anything new to users.
  const onSubmit = (event: FormEvent) => { event.preventDefault(); if (!busy) submit(false) }

  return (
    <div className="min-h-full pb-28">
      <ScreenHeader title={title} onBack={() => confirmLeave(editor.back)} />
      <form className="mx-auto flex max-w-xl flex-col gap-4 p-4" onSubmit={onSubmit} noValidate>
        <p className="rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-dark">
          <span className="font-semibold">{t(`studio.status.${item?.status ?? 'new'}`)}</span>{' '}
          {t(`studio.statusText.${item?.status ?? 'new'}`)}
        </p>
        {children}
        <ErrorText message={inputError ?? editor.error} />
        {editor.conflict && <Button type="button" variant="secondary" onClick={editor.reload}>{t('studio.reload')}</Button>}
        {draft ? (
          <>
            <Button type="button" disabled={busy} onClick={() => submit(true)}>{t(busy ? 'common.saving' : 'studio.publish')}</Button>
            <Button type="submit" variant="secondary" disabled={busy}>{t('studio.saveDraft')}</Button>
          </>
        ) : (
          <Button type="submit" disabled={busy || !dirty}>{t(busy ? 'common.saving' : 'studio.save')}</Button>
        )}
      </form>

      {item && (
        <div className="mx-auto flex max-w-xl flex-col gap-3 px-4">
          {unverified && (
            <Button variant="secondary" disabled={busy || dirty} onClick={() => editor.act({ name: 'verify' })}>{t('studio.verify')}</Button>
          )}
          {item.status === 'archived' ? (
            <Button variant="secondary" disabled={busy} onClick={() => confirmLeave(() => editor.act({ name: 'restore' }))}>{t('studio.restore')}</Button>
          ) : archiveBlocked ? (
            <p className="text-sm text-muted">{archiveBlocked}</p>
          ) : (
            <Button variant="ghost" className="text-danger" disabled={busy} onClick={() => confirmLeave(() => editor.act({ name: 'archive' }))}>{t('studio.archive')}</Button>
          )}
          <h2 className="mt-4 text-lg font-bold tracking-tight">{t('studio.history')}</h2>
          <ChangeList
            objectId={item.id}
            busy={busy}
            onRevert={(change) => {
              if (window.confirm(t('studio.revertConfirm', { time: changeTime(change.created_at) }))) {
                editor.act({ name: 'revert', change_id: change.id, revision: item.revision })
              }
            }}
          />
        </div>
      )}
    </div>
  )
}
