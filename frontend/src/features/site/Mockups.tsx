import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { MACRO_COLORS } from '../../components/macroColors'
import { Arc, MacroBar, Sparkline } from '../../components/Viz'
import { ExerciseThumb } from '../training/ExerciseImage'

/**
 * Example screens for the site, built from the app's own pieces (so they follow the theme and stay
 * sharp) with fixed example numbers. Decorative: the text next to them says what they show.
 */
export function Phone({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { t } = useTranslation()
  return (
    <div className={`site-phone ${className}`} role="img" aria-label={t('site.mock.label')}>
      <div className="site-phone-screen" aria-hidden>
        <span className="site-phone-notch" />
        {children}
      </div>
    </div>
  )
}

const bench = { slug: 'bench-press', name: 'Bench press', muscle: 'chest' as const }
const row = { slug: 'barbell-row', name: 'Barbell row', muscle: 'back' as const }

export function TodayScreen() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2.5 p-3 pt-8">
      <p className="font-display px-1 text-xl">{t('site.mock.today')}</p>
      <div className="hero-panel !rounded-[20px] !p-3.5">
        <span className="topo-layer" />
        <p className="text-[10px] font-medium text-[#a9c4b6]">{t('site.mock.plan')}</p>
        <p className="font-display mt-0.5 text-lg leading-tight">{t('site.mock.workout')}</p>
        <p className="mt-0.5 text-[10px] text-white/70">{t('site.mock.muscles')}</p>
        <div className="mt-2 flex">
          <span className="rounded-full ring-2 ring-[#123826]"><ExerciseThumb exercise={bench} size="sm" round /></span>
          <span className="-ml-2 rounded-full ring-2 ring-[#123826]"><ExerciseThumb exercise={row} size="sm" round /></span>
        </div>
        <span className="hero-panel-action mt-2.5 !min-h-9 w-full text-xs">▶ {t('site.mock.start')}</span>
      </div>
      <div className="app-card flex items-center gap-3 !p-3">
        <Arc value={1640} max={2300} size={70} stroke={7} label="">
          <span className="font-display text-base leading-none">1640</span>
        </Arc>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-[10px]">
          <MacroBar row label="P" value={118} target={160} color={MACRO_COLORS.protein} />
          <MacroBar row label="UH" value={170} target={250} color={MACRO_COLORS.carbs} />
          <MacroBar row label="M" value={48} target={70} color={MACRO_COLORS.fat} />
        </div>
      </div>
      <div className="app-card !p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] text-muted">{t('site.mock.week')}</span>
          <span className="text-[10px] font-semibold text-accent">{t('site.mock.streak')}</span>
        </div>
        <p className="font-display mt-1 text-2xl leading-none">3<span className="text-muted">/4</span> <span className="text-[11px] font-normal text-muted">{t('site.mock.workouts')}</span></p>
        <div className="mt-2 grid grid-cols-7 items-end gap-1">
          {[1, 0, 1, 0, 1, 0, 0].map((done, i) => (
            <span key={i} className={`h-6 rounded-md ${done ? 'bg-accent' : 'bg-brand-soft'}`} />
          ))}
        </div>
      </div>
    </div>
  )
}

export function WorkoutScreen() {
  const { t } = useTranslation()
  const sets = [[60, 10, true], [65, 8, true], [65, 8, false]] as const
  return (
    <div className="flex flex-col gap-2.5 p-3 pt-8">
      <div className="app-card grid grid-cols-3 gap-1 !p-2.5 text-center">
        {[['38:12', 'min'], ['3 240', 'kg'], ['9/14', t('site.mock.set')]].map(([v, l]) => (
          <span key={l}><span className="block text-sm font-semibold tabular-nums">{v}</span><span className="text-[9px] text-muted">{l}</span></span>
        ))}
      </div>
      <div className="app-card !p-3">
        <div className="flex items-center gap-2">
          <ExerciseThumb exercise={bench} size="md" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-tight">{t('site.mock.bench')}</p>
            <p className="text-[10px] text-muted">{t('site.mock.last')}: 62,5 × 8</p>
          </div>
        </div>
        <div className="mt-2.5 flex flex-col gap-1.5">
          {sets.map(([kg, reps, done], i) => (
            <div key={i} className={`grid grid-cols-[18px_1fr_1fr_26px] items-center gap-2 rounded-xl px-2 py-1.5 text-[12px] tabular-nums ${done ? 'bg-brand-soft' : 'bg-surface'}`}>
              <span className="text-muted">{i + 1}</span>
              <span className="font-semibold">{kg} kg</span>
              <span className="font-semibold">× {reps}</span>
              <span className={`grid size-6 place-items-center rounded-full text-[11px] ${done ? 'bg-accent text-on-accent' : 'ring-1 ring-line text-muted'}`}>✓</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mx-auto flex items-center gap-2 rounded-full bg-[#10291d] px-3.5 py-2 text-[11px] font-semibold text-white">
        <span className="size-1.5 rounded-full bg-[#5fe3a8]" />{t('site.mock.rest')} 1:24
      </div>
      <div className="app-card flex items-center gap-2 !p-3 opacity-80">
        <ExerciseThumb exercise={row} size="md" />
        <p className="text-[13px] font-semibold">{t('site.mock.row')}</p>
      </div>
    </div>
  )
}

export function NutritionScreen() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2.5 p-3 pt-8">
      <div className="app-card flex flex-col items-center !p-3">
        <Arc value={1640} max={2300} size={112} stroke={10} label="">
          <span className="font-display text-2xl leading-none">1640</span>
          <span className="mt-0.5 text-[9px] text-muted">{t('site.mock.kcal')}</span>
        </Arc>
        <div className="mt-2 grid w-full grid-cols-3 gap-2 text-[10px]">
          <MacroBar label="P" value={118} target={160} color={MACRO_COLORS.protein} />
          <MacroBar label="UH" value={170} target={250} color={MACRO_COLORS.carbs} />
          <MacroBar label="M" value={48} target={70} color={MACRO_COLORS.fat} />
        </div>
      </div>
      {[[t('site.mock.breakfast'), t('site.mock.oats'), 420], [t('site.mock.lunch'), t('site.mock.chicken'), 680], [t('site.mock.snack'), t('site.mock.snackFood'), 240]].map(([meal, food, kcal]) => (
        <div key={meal} className="app-card !p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] font-semibold">{meal}</span>
            <span className="text-[11px] tabular-nums text-muted">{kcal} kcal</span>
          </div>
          <p className="mt-1 text-[11px] text-muted">{food}</p>
        </div>
      ))}
    </div>
  )
}

export function ProgressScreen() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2.5 p-3 pt-8">
      <div className="app-card !p-3">
        <span className="text-[11px] text-muted">{t('site.mock.weight')}</span>
        <p className="font-display mt-0.5 text-3xl leading-none">78,4 <span className="text-sm font-normal text-muted">kg</span></p>
        <p className="mt-1 text-[10px] font-semibold text-accent">−1,6 kg {t('site.mock.month')}</p>
        <Sparkline values={[80, 79.8, 79.9, 79.5, 79.2, 79.3, 78.9, 78.7, 78.4]} width={220} height={60} className="mt-2" />
      </div>
      <div className="app-card !p-3">
        <span className="text-[11px] text-muted">{t('site.mock.week')}</span>
        <div className="mt-2 flex justify-between">
          {[1, 1, 0, 1, 0, 0, 0].map((done, i) => (
            <span key={i} className={`grid size-6 place-items-center rounded-full text-[10px] ${done ? 'bg-accent text-on-accent' : 'ring-1 ring-line'}`}>{done ? '✓' : ''}</span>
          ))}
        </div>
        <p className="mt-2 text-[10px] font-semibold text-accent">{t('site.mock.streak')}</p>
      </div>
      <div className="app-card !p-3">
        <span className="text-[11px] text-muted">{t('site.mock.measures')}</span>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {[[t('site.mock.waist'), '82', '−3'], [t('site.mock.chest'), '101', '+1']].map(([label, cm, change]) => (
            <div key={label} className="rounded-xl bg-surface px-2.5 py-2">
              <span className="block text-[10px] text-muted">{label}</span>
              <span className="text-sm font-semibold tabular-nums">{cm} cm</span> <span className="text-[10px] text-muted">{change}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="app-card !p-3">
        <span className="text-[11px] text-muted">{t('site.mock.goal')}</span>
        <p className="mt-0.5 text-[13px] font-semibold">{t('site.mock.goalText')}</p>
        <div className="mt-2 h-1.5 rounded-full bg-brand-soft"><div className="h-full w-[62%] rounded-full bg-accent" /></div>
      </div>
    </div>
  )
}

export function CoachScreen() {
  const { t } = useTranslation()
  const clients = [['JP', 'c1', true], ['NM', 'c2', false], ['SK', 'c3', false]] as const
  return (
    <div className="flex flex-col gap-2.5 p-3 pt-8">
      <p className="font-display px-1 text-xl">{t('site.mock.clients')}</p>
      <div className="hero-panel !rounded-[20px] !p-3.5">
        <span className="topo-layer" />
        <p className="text-[10px] text-[#a9c4b6]">{t('site.mock.review')}</p>
        <p className="font-display text-3xl leading-none">2</p>
      </div>
      {clients.map(([initials, key, alert]) => (
        <div key={key} className="app-card flex items-center gap-2.5 !p-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-bold text-brand-dark">{initials}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-semibold">{t(`site.mock.${key}`)}</span>
            <span className={`block truncate text-[10px] ${alert ? 'font-semibold text-accent' : 'text-muted'}`}>{t(`site.mock.${key}Status`)}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** Today's calories and macros, as the card on the Today screen shows them. */
export function MacroCard() {
  const { t } = useTranslation()
  return (
    <div className="app-card flex items-center gap-4 !p-4" aria-hidden>
      <Arc value={1640} max={2300} size={84} stroke={8} label="">
        <span className="font-display text-lg leading-none">1640</span>
        <span className="mt-0.5 text-[9px] text-muted">{t('site.mock.kcal')}</span>
      </Arc>
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-[11px]">
        <MacroBar row label="P" value={118} target={160} color={MACRO_COLORS.protein} />
        <MacroBar row label="UH" value={170} target={250} color={MACRO_COLORS.carbs} />
        <MacroBar row label="M" value={48} target={70} color={MACRO_COLORS.fat} />
      </div>
    </div>
  )
}

/** Body weight over the last weeks, as the Progress screen shows it. */
export function WeightCard() {
  const { t } = useTranslation()
  return (
    <div className="app-card !p-4" aria-hidden>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-muted">{t('site.mock.weight')}</span>
        <span className="text-[11px] font-semibold text-accent">{t('site.hero.chipWeight')}</span>
      </div>
      <p className="font-display mt-1 text-3xl leading-none">78,4 <span className="text-sm font-normal text-muted">kg</span></p>
      <Sparkline values={[80, 79.8, 79.9, 79.5, 79.2, 79.3, 78.9, 78.7, 78.4]} width={260} height={56} className="mt-3 w-full" />
    </div>
  )
}
