import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Card } from '../../components/ui'
import type { PlanPicture } from './ImportSource'

/** The picture next to what was read from it, with the numbers that were hard to read. */
export function PictureCheck({ picture, ignore }: { picture: PlanPicture; ignore?: (line: string) => boolean }) {
  const { t } = useTranslation()
  const { file } = picture
  const [big, setBig] = useState(false)
  const show = useCallback((image: HTMLImageElement | null) => {
    if (!image) return
    const url = URL.createObjectURL(file)
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  const doubtful = picture.doubtful.filter((line) => !ignore?.(line))
  return (
    <Card title={t('importPlan.picture.title')}>
      <p className="text-sm text-muted">{t('importPlan.picture.text')}</p>
      {doubtful.length > 0 && (
        <div className="mt-2 rounded-xl bg-accent/15 px-3 py-2 text-sm">
          <p className="font-semibold">{t('importPlan.picture.doubtful')}</p>
          <ul className="mt-1 list-disc pl-5">{doubtful.slice(0, 12).map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
      )}
      <button type="button" aria-pressed={big} aria-label={t(big ? 'importPlan.picture.smaller' : 'importPlan.picture.bigger')} onClick={() => setBig(!big)} data-tab-swipe-ignore
        className="mt-3 block max-h-[70vh] w-full overflow-auto rounded-xl text-left ring-1 ring-line">
        <img ref={show} alt={t('importPlan.picture.title')} className={`block h-auto ${big ? 'w-[300%] max-w-none' : 'w-full'}`} />
      </button>
    </Card>
  )
}
