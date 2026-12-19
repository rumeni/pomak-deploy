import { useTranslation } from 'react-i18next'

import { Card, LoadingScreen, ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { ChangesList } from './ChangesList'
import { WeekOptions } from './WeekOptions'
import { useProgramEditor, type ProgramEditor } from './useProgramEditor'

export function ProgressionPage() {
  return <ProgressionEditor editor={useProgramEditor()} />
}

/** Every week's changes on one screen, to enter the whole progression at once. */
export function ProgressionEditor({ editor }: { editor: ProgramEditor }) {
  const { t } = useTranslation()
  const { program, routines } = editor
  const back = useBackTo(editor.base)
  if (editor.failed) return <><ScreenHeader title={t('myProgram.progression')} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('myProgram.progression')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <p className="text-sm text-muted">{t('myProgram.progressionIntro')}</p>
        {program.weeks.map((_week, i) => (
          <Card key={i}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight text-ink">{t('myProgram.week', { week: i + 1 })}</h2>
              <WeekOptions editor={editor} week={i + 1} />
            </div>
            {i === 0 ? <p className="text-sm text-muted">{t('myProgram.startingPlan')}</p> : <ChangesList editor={editor} program={program} routines={routines} week={i + 1} />}
          </Card>
        ))}
      </div>
    </div>
  )
}
