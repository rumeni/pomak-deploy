import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, FormError } from '../../components/ui'
import { htmlBlocks, textBlocks, type Block } from './document'
import { IMPORT_ICON } from './icon'
import { ACCEPTED, ReadError, readPlanFile } from './readFile'
import { isPicture, readPicture } from './readPicture'

/** The picture a plan was read from, to compare it with what was recognised. */
export interface PlanPicture { file: File; doubtful: string[] }

/** The first step: a file, or text pasted from anywhere. It is read on this device. */
export function ImportSource({ kind, problem, onRead }: { kind: 'training' | 'nutrition'; problem: string | null; onRead: (blocks: Block[], picture?: PlanPicture) => void }) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  /** How much of a picture is read; null for other files, which take no time. */
  const [share, setShare] = useState<number | null>(null)
  const [reading, setReading] = useState(false)
  const [over, setOver] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const read = async (file: File | undefined) => {
    if (!file || reading) return
    setReading(true)
    setError(null)
    try {
      if (await isPicture(file)) {
        setShare(0)
        const { blocks, doubtful } = await readPicture(file, setShare)
        onRead(blocks, { file, doubtful })
      } else onRead(await readPlanFile(file))
    } catch (cause) { setError(t(`importPlan.problem.${cause instanceof ReadError ? cause.problem : 'broken'}`)) }
    finally { setReading(false); setShare(null) }
  }
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); void read(event.dataTransfer.files[0]) }
  const paste = (event: ClipboardEvent) => {
    const file = event.clipboardData.files[0]
    const html = event.clipboardData.getData('text/html')
    if (file && !html) { event.preventDefault(); void read(file); return }
    // A table copied from Word or Excel keeps its cells, which plain text would mix up.
    if (!/<table/i.test(html)) return
    const blocks = htmlBlocks(html)
    if (blocks.some((b) => b.kind === 'table')) { event.preventDefault(); setError(null); onRead(blocks) }
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t(`importPlan.${kind}.intro`)}</p>
      <button
        type="button" disabled={reading} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={`flex min-h-44 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed bg-card p-6 text-center active:bg-brand-soft ${over ? 'border-accent bg-brand-soft' : 'border-line'}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden className="size-9 text-accent" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={IMPORT_ICON} /></svg>
        <span role="status" className="text-lg font-bold tabular-nums">{share !== null ? t('importPlan.readingPicture', { percent: Math.round(share * 100) }) : t(reading ? 'importPlan.reading' : 'importPlan.chooseFile')}</span>
        <span className="text-sm text-muted">{t('importPlan.kinds')}</span>
        <span className="hidden text-sm text-muted [@media(pointer:fine)]:block">{t('importPlan.dropHint')}</span>
      </button>
      <input ref={input} type="file" accept={ACCEPTED} aria-label={t('importPlan.chooseFile')} className="sr-only" tabIndex={-1} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
      <Button variant="secondary" disabled={reading} className="hidden [@media(pointer:coarse)]:block" onClick={() => camera.current?.click()}>{t('importPlan.takePhoto')}</Button>
      <input ref={camera} type="file" accept="image/*" capture="environment" aria-label={t('importPlan.takePhoto')} className="sr-only" tabIndex={-1} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
      <FormError message={error ?? problem} />
      <p className="flex items-center gap-3 text-sm text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t('importPlan.or')}</p>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">{t('importPlan.paste')}</span>
        <textarea value={text} rows={6} placeholder={t(`importPlan.${kind}.example`)} onPaste={paste} onChange={(e) => setText(e.target.value)}
          className="w-full rounded-xl border border-line bg-card p-3 text-base outline-none focus:border-brand" />
      </label>
      <Button variant="secondary" disabled={!text.trim() || reading} onClick={() => { setError(null); onRead(textBlocks(text)) }}>{t('importPlan.recognise')}</Button>
      <p className="text-xs text-muted">{t('importPlan.private')}</p>
    </div>
  )
}
