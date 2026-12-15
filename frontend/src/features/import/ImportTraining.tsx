import { useMutation, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { Button, Card, Field, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useAskBeforeBack, useBackTo, useCloseOnBack } from '../../lib/backNavigation'
import { uuid } from '../../lib/uuid'
import type { Weekday } from '../coach/plansApi'
import { useExercises, type Exercise } from '../training/api'
import { newProgram, spreadOverWeek, type ProgramDay } from '../training/myProgram'
import { useProgramEditor } from '../training/useProgramEditor'
import { ChooseMatch } from './ChooseMatch'
import { allLines, type Block } from './document'
import { ImportSource, type PlanPicture } from './ImportSource'
import { loadMemory, nameKey, saveMemory } from './memory'
import { nutritionLines } from './parseNutrition'
import { ProgramReview } from './ImportProgram'
import { readProgram, type ReadProgram, type ReadWorkout } from './parseTraining'
import { isMultiWeek } from './program'
import { ImportSummary, MatchRow } from './parts'
import { PictureCheck } from './PictureCheck'
import { findExercises, lostIn, MAX_EXERCISES, readText, toRoutine } from './resolveTraining'
import { shorthandOf } from './shorthand'
import { catalog } from './words'

/** Workouts from a file: for oneself, or (`coach`) among a coach's workouts and programs. */
export function ImportTrainingPage({ coach = false }: { coach?: boolean }) {
  const { t } = useTranslation()
  const given = (useLocation().state as { blocks?: Block[] } | null)?.blocks
  const [read, setRead] = useState<ReadProgram | null>(() => { const found = given ? readProgram(given) : null; return found?.workouts.length ? found : null })
  const workouts = read?.workouts ?? null
  const [problem, setProblem] = useState<'nothing' | 'nutrition' | null>(null)
  const [source, setSource] = useState<Block[]>([])
  const [picture, setPicture] = useState<PlanPicture>()
  const toParent = useBackTo(coach ? '/trener/programi' : '/trening')
  const exercises = useExercises('', '')
  const again = () => setRead(null)
  useCloseOnBack(again, !!workouts)

  const onRead = (blocks: Block[], from?: PlanPicture) => {
    const found = readProgram(blocks)
    setPicture(from)
    setSource(blocks)
    setProblem(found.workouts.length ? null : nutritionLines(allLines(blocks)) >= 2 ? 'nutrition' : 'nothing')
    if (found.workouts.length) setRead(found)
  }
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('importPlan.training.title')} onBack={workouts ? again : toParent} />
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
        {!workouts ? (
          <>
            <ImportSource kind="training" problem={problem && t(`importPlan.training.${problem}`)} onRead={onRead} />
            {problem === 'nutrition' && !coach && <Link to="/ishrana/unos" state={{ blocks: source }} replace className="app-button flex min-h-12 items-center justify-center bg-brand font-semibold text-white">{t('importPlan.toNutrition')}</Link>}
          </>
        ) : exercises.isError ? <p className="text-center text-danger">{t('errors.loadFailed')}</p>
          : !exercises.data || !read ? <LoadingScreen /> : <>
            {picture && <PictureCheck picture={picture} />}
            {isMultiWeek(read) ? <ProgramReview read={read} exercises={exercises.data} coach={coach} /> : <Review workouts={read.workouts} rules={read.rules} exercises={exercises.data} coach={coach} />}
          </>}
      </div>
    </div>
  )
}

const MAX_DAYS = 7

function Review({ workouts, rules, exercises, coach }: { workouts: ReadWorkout[]; rules: string[]; exercises: Exercise[]; coach: boolean }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const ownerId = me?.id ?? ''
  const list = useMemo(() => catalog(exercises, shorthandOf), [exercises])
  const byId = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises])
  const found = useMemo(() => findExercises(workouts, list, byId, loadMemory(ownerId, 'training')), [workouts, list, byId, ownerId])
  const [picked, setPicked] = useState<Record<string, Exercise | null>>({})
  const groups = [...new Set(workouts.map((w) => w.group))]
  // Several programs in one file: the first one, until others are chosen.
  const [group, setGroup] = useState(groups.slice(0, 1))
  const [left, setLeft] = useState<number[]>([])
  const [names, setNames] = useState<Record<number, string>>({})
  const [open, setOpen] = useState<string | null>(null)
  const [ids] = useState(() => new Map<string, string>())
  const program = useProgramEditor()
  const [wantsProgram, setWantsProgram] = useState(workouts.length > 1)
  const [programName, setProgramName] = useState('')
  const [programId] = useState(uuid)
  const allowLeaving = useAskBeforeBack(true, t('common.leaveUnsaved'))

  const entry = new Map(found.map((f) => [f.key, f]))
  const chosen = (key: string) => (key in picked ? picked[key] : entry.get(key)?.best ?? null)
  const confirmed = (key: string) => key in picked || entry.get(key)?.level === 'sure'
  const nameOf = (i: number) => (names[i] ?? workouts[i].name).trim() || t('importPlan.training.workoutNumber', { number: i + 1 })
  const shownHere = workouts.map((_w, i) => i).filter((i) => group.includes(workouts[i].group))
  const inUse = new Set(shownHere.filter((i) => !left.includes(i)).flatMap((i) => workouts[i].exercises.map((e) => nameKey(e.name))))
  const used = found.filter((f) => inUse.has(f.key))
  const defaultProgramName = (group.length === 1 && group[0].slice(0, 100)) || t('importPlan.training.programDefault')
  const selected = shownHere.filter((i) => !left.includes(i) && workouts[i].exercises.some((e) => chosen(nameKey(e.name))))
  const canProgram = selected.length > 0 && selected.length <= MAX_DAYS
  const units = { kg: 'kg', toFailure: t('importPlan.training.toFailure'), sets: t('importPlan.training.sets') }

  const save = useMutation({
    networkMode: 'always',
    mutationFn: async (): Promise<string> => {
      const saved: { index: number; id: string }[] = []
      for (const index of selected) {
        const body = toRoutine('', nameOf(index), workouts[index], chosen, { toFailure: t('importPlan.training.toFailureNote'), seconds: (n) => `${n} s` })
        // The same workout keeps its ID, so a second try after a lost answer does not make another one.
        const key = `${index}|${JSON.stringify(body)}`
        const id = ids.get(key) ?? uuid()
        ids.set(key, id)
        try { await api.post('/training/routines/?create_only=1', { ...body, id }) }
        catch (error) { if (!(axios.isAxiosError(error) && error.response?.status === 412)) throw error }
        saved.push({ index, id })
      }
      if (!wantsProgram || !canProgram) return coach ? '/trener/programi' : '/trening/moji'
      const weekdays = saved.map((s) => workouts[s.index].weekday)
      const days: ProgramDay[] = weekdays.every((d) => d !== null) && new Set(weekdays).size === weekdays.length
        ? saved.map((s, i) => ({ weekday: weekdays[i] as Weekday, routine_id: s.id })).sort((a, b) => a.weekday - b.weekday)
        : spreadOverWeek(saved.map((s) => s.id), saved.length)
      const name = programName.trim() || defaultProgramName
      if (coach) {
        await api.post('/coach/templates/?create_only=1', { id: programId, name, notes: '', weeks: null, program_weeks: [{ days, changes: [] }] })
        await qc.invalidateQueries({ queryKey: ['coach-templates'] })
        return `/trener/programi/sablon/${programId}`
      }
      await api.put('/training/program/', { ...newProgram(name, program.today, days), revision: program.isNew ? null : program.program?.revision ?? null })
      await qc.invalidateQueries({ queryKey: ['my-program'] })
      return '/trening/program'
    },
    onSuccess: async (to) => {
      saveMemory(ownerId, 'training', { names: Object.fromEntries(Object.entries(picked).flatMap(([key, e]) => (e ? [[key, e.id]] : []))), grams: {} })
      await qc.invalidateQueries({ queryKey: ['routines'] })
      allowLeaving()
      navigate(to, { replace: true })
    },
  })
  const submit = () => {
    if (save.isPending) return
    if (!coach && wantsProgram && canProgram && !program.isNew && program.program && !window.confirm(t('myProgram.replaceConfirm', { name: program.program.name }))) return
    save.mutate()
  }
  const unsure = used.filter((f) => f.level !== 'sure')
  // What the saved workouts cannot keep, or fill in, said instead of dropped unseen.
  const lost = [...new Map(selected.flatMap((i) => [
    ...workouts[i].exercises.flatMap((read) => { const e = chosen(nameKey(read.name)); return e ? lostIn(read, e).map((what) => [`${nameKey(read.name)}|${what}`, t(`importPlan.program.lost.${what}`, { exercise: read.name })]) : [] }),
    ...(workouts[i].exercises.filter((e) => chosen(nameKey(e.name))).length > MAX_EXERCISES ? [[`many|${i}`, t('importPlan.program.warning.tooManyExercises', { workout: nameOf(i) })]] : []),
  ] as [string, string][])).values()]
  const opened = open === null ? undefined : entry.get(open)
  const firstUse = (key: string) => workouts.flatMap((w) => w.exercises).find((e) => nameKey(e.name) === key)!

  return (
    <>
      {groups.length > 1 && (
        <Card title={t('importPlan.training.whichProgram')}>
          <ul className="flex flex-col gap-1">
            {groups.map((name) => (
              <li key={name}>
                <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
                  <input type="checkbox" checked={group.includes(name)} onChange={(e) => setGroup((old) => (e.target.checked ? [...old, name] : old.filter((x) => x !== name)))} className="size-6 shrink-0 accent-brand" />
                  {name}
                </label>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ImportSummary sure={used.filter((f) => confirmed(f.key)).length} total={used.length} text={t('importPlan.training.checkText')} />
      {lost.length > 0 && (
        <Card title={t('importPlan.program.warnings')}>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">{lost.map((text) => <li key={text}>{text}</li>)}</ul>
        </Card>
      )}
      {rules.length > 0 && (
        // Weeks described in words: their numbers are not made up here; the words stay in sight.
        <Card title={t('importPlan.program.rulesTitle')}>
          <p className="text-sm text-muted">{t('importPlan.program.rulesText')}</p>
          <ul className="mt-2 flex flex-col gap-1 text-sm">{rules.map((rule, i) => <li key={i} className="[overflow-wrap:anywhere]">{rule}</li>)}</ul>
        </Card>
      )}
      {unsure.length > 0 && (
        <Card title={t('importPlan.check')}>
          <ul className="-mx-4">
            {unsure.map((f) => (
              <MatchRow key={f.key} written={f.name} detail={f.times > 1 ? `×${f.times}` : readText(firstUse(f.key), units)} chosen={chosen(f.key)?.name ?? null} confirmed={confirmed(f.key)} leftText={t('importPlan.training.leftOut')} onChange={() => setOpen(f.key)} onConfirm={() => setPicked((old) => ({ ...old, [f.key]: chosen(f.key) }))} />
            ))}
          </ul>
        </Card>
      )}
      {shownHere.map((i) => {
        const workout = workouts[i]
        const shown = !left.includes(i)
        return (
          <section key={i} className={`rounded-2xl bg-card ring-1 ring-line ${shown ? '' : 'opacity-60'}`}>
            <div className="flex items-center gap-3 px-4 py-3">
              <input type="checkbox" checked={shown} aria-label={t('importPlan.training.include', { name: nameOf(i) })} onChange={() => setLeft((old) => (shown ? [...old, i] : old.filter((x) => x !== i)))} className="size-6 shrink-0 accent-brand" />
              <input value={names[i] ?? workout.name} placeholder={nameOf(i)} maxLength={100} aria-label={t('importPlan.training.workoutName', { number: i + 1 })} onChange={(e) => setNames((old) => ({ ...old, [i]: e.target.value }))}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-base font-bold outline-none focus:border-brand" />
              {workout.weekday !== null && <span className="shrink-0 text-sm text-muted">{t(`mySchedule.dayAria.${workout.weekday as Weekday}`)}</span>}
            </div>
            {shown && (
              <ul className="border-t border-line px-4 py-1">
                {workout.exercises.map((read, j) => {
                  const key = nameKey(read.name)
                  if (!entry.has(key)) return null
                  const exercise = chosen(key)
                  return (
                    <li key={j}>
                      <button type="button" onClick={() => setOpen(key)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg py-1 text-left text-sm active:bg-brand-soft">
                        <span className={`min-w-0 flex-1 ${exercise ? 'font-medium' : 'text-muted line-through'}`}>{exercise?.name ?? read.name}{!confirmed(key) && <span className="ml-1 font-bold text-accent" title={t('importPlan.check')}>?</span>}</span>
                        <span className="shrink-0 text-muted tabular-nums">{readText(read, units)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}

      <Card>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={wantsProgram && canProgram} disabled={!canProgram} onChange={(e) => setWantsProgram(e.target.checked)} className="size-6 shrink-0 accent-brand" />
          <span>
            <span className="block font-semibold">{t(coach ? 'importPlan.training.coachProgram' : 'importPlan.training.myProgram')}</span>
            <span className="block text-sm text-muted">{t(selected.length > MAX_DAYS ? 'importPlan.training.tooManyForProgram' : 'importPlan.training.programText')}</span>
          </span>
        </label>
        {wantsProgram && canProgram && <div className="mt-3"><Field label={t('importPlan.training.programName')} name="program-name" maxLength={100} placeholder={defaultProgramName} value={programName} onChange={(e) => setProgramName(e.target.value)} /></div>}
      </Card>
      <FormError message={save.isError ? errorMessage(save.error) : null} />
      <Button disabled={!selected.length || save.isPending || (!coach && wantsProgram && !program.program)} onClick={submit}>{save.isPending ? t('common.saving') : t('importPlan.training.save', { count: selected.length })}</Button>

      {opened && (
        <ChooseMatch written={opened.name} options={opened.options} chosen={chosen(opened.key)} list={list} leaveLabel={t('importPlan.training.leaveOut')}
          onPick={(exercise) => { setPicked((old) => ({ ...old, [opened.key]: exercise })); setOpen(null) }} onClose={() => setOpen(null)} />
      )}
    </>
  )
}
