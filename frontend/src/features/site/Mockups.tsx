import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { MACRO_COLORS } from '../../components/macroColors'
import { Arc, MacroBar, Sparkline } from '../../components/Viz'
import { getFormatLocale } from '../../lib/format'
import benchThumb96 from '../../assets/site-exercises/bench-press-start-96.webp?no-inline'
import benchThumb192 from '../../assets/site-exercises/bench-press-start-192.webp?no-inline'
import rowThumb96 from '../../assets/site-exercises/barbell-row-start-96.webp?no-inline'
import rowThumb192 from '../../assets/site-exercises/barbell-row-start-192.webp?no-inline'
import benchStart224 from '../../assets/site-exercises/bench-press-start-224.webp?no-inline'
import benchPeak224 from '../../assets/site-exercises/bench-press-peak-224.webp?no-inline'

/** Mock numbers in the page's language: "78,4" / "3.240" in Serbian, "78.4" / "3,240" in English. */
const num = (value: number) => new Intl.NumberFormat(getFormatLocale(), { maximumFractionDigits: 1 }).format(value)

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

// These decorative phone mockups need only two small, precached pictures, not the
// full training image catalogue and its runtime fallback logic.
const thumbImages = {
  bench: [benchThumb96, benchThumb192],
  row: [rowThumb96, rowThumb192],
} as const

function MockExerciseThumb({ exercise, size = 'md', round = false }: {
  exercise: keyof typeof thumbImages; size?: 'sm' | 'md'; round?: boolean
}) {
  const [small, large] = thumbImages[exercise]
  const box = size === 'sm' ? 'size-11 rounded-xl' : 'size-14 rounded-2xl'
  return (
    <span className={`${round ? 'size-11 rounded-full' : box} flex shrink-0 items-center justify-center overflow-hidden exercise-art ring-1 ring-line/70`} aria-hidden>
      <img src={small} srcSet={`${small} 96w, ${large} 192w`} sizes={size === 'sm' ? '44px' : '56px'}
        alt="" decoding="async" loading="lazy" className="size-full object-cover scale-[1.12]" />
    </span>
  )
}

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
          <span className="rounded-full ring-2 ring-[#123826]"><MockExerciseThumb exercise="bench" size="sm" round /></span>
          <span className="-ml-2 rounded-full ring-2 ring-[#123826]"><MockExerciseThumb exercise="row" size="sm" round /></span>
        </div>
        <span className="hero-panel-action mt-2.5 !min-h-9 w-full text-xs">▶ {t('site.mock.start')}</span>
      </div>
      <div className="app-card flex items-center gap-3 !p-3">
        <Arc value={1640} max={2300} size={70} stroke={7} label="">
          <span className="font-display text-base leading-none">1640</span>
        </Arc>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-[10px]">
          <MacroBar row label={t('nutrition.proteinShort')} value={118} target={160} color={MACRO_COLORS.protein} />
          <MacroBar row label={t('nutrition.carbsShort')} value={170} target={250} color={MACRO_COLORS.carbs} />
          <MacroBar row label={t('nutrition.fatShort')} value={48} target={70} color={MACRO_COLORS.fat} />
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
        {[['38:12', 'min'], [num(3240), 'kg'], ['9/14', t('site.mock.set')]].map(([v, l]) => (
          <span key={l}><span className="block text-sm font-semibold tabular-nums">{v}</span><span className="text-[9px] text-muted">{l}</span></span>
        ))}
      </div>
      <div className="app-card !p-3">
        <div className="flex items-center gap-2">
          <MockExerciseThumb exercise="bench" size="md" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-tight">{t('site.mock.bench')}</p>
            <p className="text-[10px] text-muted">{t('site.mock.last')}: {num(62.5)} × 8</p>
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
        <MockExerciseThumb exercise="row" size="md" />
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
          <MacroBar label={t('nutrition.proteinShort')} value={118} target={160} color={MACRO_COLORS.protein} />
          <MacroBar label={t('nutrition.carbsShort')} value={170} target={250} color={MACRO_COLORS.carbs} />
          <MacroBar label={t('nutrition.fatShort')} value={48} target={70} color={MACRO_COLORS.fat} />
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
        <p className="font-display mt-0.5 text-3xl leading-none">{num(78.4)} <span className="text-sm font-normal text-muted">kg</span></p>
        <p className="mt-1 text-[10px] font-semibold text-accent">−{num(1.6)} kg {t('site.mock.month')}</p>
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
  const clients = [
    ['JP', 'c1', 'review', 3, '#0f7a4e'],
    ['NM', 'c2', 'plan', 4, '#2b6cb0'],
    ['SK', 'c3', 'ok', 2, '#b7791f'],
    ['MT', 'c4', 'late', 1, '#805ad5'],
  ] as const
  return (
    <div className="flex flex-col gap-2.5 p-3 pt-8">
      <div className="flex items-baseline justify-between px-1">
        <p className="font-display text-xl">{t('site.mock.clients')}</p>
        <span className="text-[10px] text-muted">{t('site.mock.week')}</span>
      </div>
      <div className="hero-panel !rounded-[20px] !p-3.5">
        <span className="topo-layer" />
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[10px] text-[#a9c4b6]">{t('site.mock.review')}</p>
            <p className="font-display text-3xl leading-none">2</p>
          </div>
          <p className="max-w-[9rem] text-right text-[10px] leading-snug text-white/70">{t('site.mock.reviewText')}</p>
        </div>
      </div>
      {clients.map(([initials, key, state, done, color]) => (
        <div key={key} className="app-card flex items-center gap-2.5 !p-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: color }}>{initials}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-semibold">{t(`site.mock.${key}`)}</span>
            <span className={`block truncate text-[10px] ${state === 'review' ? 'font-semibold text-accent' : state === 'late' ? 'font-semibold text-[#b7791f]' : 'text-muted'}`}>{t(`site.mock.${key}Status`)}</span>
          </span>
          <span className="flex gap-0.5" title="">
            {[0, 1, 2, 3].map((i) => <span key={i} className={`h-4 w-1.5 rounded-full ${i < done ? 'bg-accent' : 'bg-brand-soft'}`} />)}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Messages with the coach: a finished workout, the coach's comment, a reply and a booking. */
export function ChatScreen() {
  const { t } = useTranslation()
  return (
    <div className="flex h-full flex-col p-3 pt-8">
      <div className="flex items-center gap-2.5 px-1 pb-3">
        <span className="grid size-9 place-items-center rounded-full bg-[#10291d] text-[12px] font-bold text-[#5fe3a8]">A</span>
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold leading-tight">{t('site.mock.chatWith')}</span>
          <span className="block text-[10px] text-muted">{t('site.mock.chatOnline')}</span>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2.5">
        <div className="ml-auto w-[82%] rounded-2xl rounded-br-md bg-[#10291d] p-3 text-white">
          <p className="text-[10px] text-[#a9c4b6]">{t('site.mock.chatDone')}</p>
          <p className="text-[13px] font-semibold">{t('site.mock.chatWorkout')}</p>
          <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[10px]">
            {[['52', 'min'], [num(4180), 'kg'], ['14', t('site.mock.set')]].map(([v, l]) => (
              <span key={l} className="rounded-lg bg-white/10 py-1"><span className="block font-semibold tabular-nums">{v}</span>{l}</span>
            ))}
          </div>
        </div>
        <p className="w-[78%] rounded-2xl rounded-bl-md bg-brand-soft px-3 py-2 text-[12px] leading-snug">{t('site.mock.coachNote')}</p>
        <p className="ml-auto w-fit max-w-[78%] rounded-2xl rounded-br-md bg-accent px-3 py-2 text-[12px] leading-snug text-on-accent">{t('site.mock.chatReply')}</p>
        <div className="mx-auto mt-1 flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-[10px] font-semibold ring-1 ring-line">
          <span className="size-1.5 rounded-full bg-accent" />{t('site.mock.chatBooking')}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-full bg-surface px-3 py-2.5 text-[11px] text-muted ring-1 ring-line">
        {t('site.mock.chatInput')}
        <span className="ml-auto grid size-6 place-items-center rounded-full bg-accent text-on-accent">
          <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </span>
      </div>
    </div>
  )
}

/** Tomorrow's bookings, one waiting for the coach's confirmation. */
export function BookingCard() {
  const { t } = useTranslation()
  return (
    <div className="app-card !p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold">{t('site.mock.tomorrow')}</span>
        <span className="text-[11px] text-muted">{t('site.mock.sessions')}</span>
      </div>
      <div className="mt-3 grid gap-2">
        <div className="flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5">
          <span className="text-sm font-semibold tabular-nums">18:00</span>
          <span className="min-w-0 flex-1"><span className="block text-[12px] font-semibold">{t('site.mock.c1')}</span><span className="block text-[10px] text-muted">{t('site.mock.session')}</span></span>
          <span className="rounded-full bg-brand-soft px-2 py-1 text-[10px] font-semibold text-brand-dark">{t('site.mock.confirmed')}</span>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5">
          <span className="text-sm font-semibold tabular-nums">19:30</span>
          <span className="min-w-0 flex-1"><span className="block text-[12px] font-semibold">{t('site.mock.c2')}</span><span className="block text-[10px] text-muted">{t('site.mock.session')}</span></span>
          <span className="rounded-full bg-accent px-2.5 py-1 text-[10px] font-semibold text-on-accent">{t('site.mock.confirm')}</span>
        </div>
      </div>
    </div>
  )
}

/** A client's message after a workout. */
export function MessageCard() {
  const { t } = useTranslation()
  return (
    <div className="app-card !p-3.5">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-full bg-[#0f7a4e] text-[10px] font-bold text-white">JP</span>
        <span className="text-[12px] font-semibold">{t('site.mock.c1')}</span>
        <span className="ml-auto text-[10px] text-muted">17:42</span>
      </div>
      <p className="mt-2 rounded-2xl rounded-tl-md bg-surface px-3 py-2 text-[12px] leading-snug">{t('site.mock.message')}</p>
    </div>
  )
}

/** The coach's note on a finished workout, as the client sees it. */
export function NoteCard() {
  const { t } = useTranslation()
  return (
    <div className="app-card !p-3.5">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-full bg-[#10291d] text-[10px] font-bold text-[#5fe3a8]">A</span>
        <span className="min-w-0">
          <span className="block text-[12px] font-semibold leading-tight">{t('site.mock.coachName')}</span>
          <span className="block text-[10px] text-muted">{t('site.mock.coachNoteOn')}</span>
        </span>
      </div>
      <p className="mt-2 rounded-2xl rounded-tl-md bg-brand-soft px-3 py-2 text-[12px] leading-snug">{t('site.mock.coachNote')}</p>
    </div>
  )
}

/** A week-by-week program and where it stands. */
export function ProgramCard() {
  const { t } = useTranslation()
  return (
    <div className="app-card !p-4">
      <span className="text-[11px] text-muted">{t('site.mock.program')}</span>
      <p className="mt-0.5 text-[15px] font-semibold">{t('site.mock.programName')}</p>
      <div className="mt-3 grid grid-cols-8 gap-1">
        {Array.from({ length: 8 }, (_, i) => <span key={i} className={`h-2 rounded-full ${i < 3 ? 'bg-accent' : i === 3 ? 'bg-accent/40' : 'bg-brand-soft'}`} />)}
      </div>
      <p className="mt-2 text-[11px] text-muted">{t('site.mock.programWeek')}</p>
    </div>
  )
}

/** One exercise moving between its two positions, as in the exercise demo. */
export function ExerciseTile({ name }: { name: string }) {
  // The compact stage scales from 420px to the viewport's width minus the 40px
  // gutters. Keep the original image option for high-density and wider displays.
  const sizes = '(max-width: 459px) calc(29.76vw - 11.9px), (max-width: 639px) 125px, 175px'
  return (
    <div className="app-card overflow-hidden !p-0">
      <div className="site-exercise-art !rounded-none" style={{ aspectRatio: '1' }}>
        <img src={benchPeak224} srcSet={`${benchPeak224} 224w, /exercises/repdb/bench-press-peak.webp 384w`} sizes={sizes} alt="" decoding="async" />
        <img src={benchStart224} srcSet={`${benchStart224} 224w, /exercises/repdb/bench-press-start.webp 384w`} sizes={sizes} alt="" decoding="async" className="site-exercise-alt" />
      </div>
      <p className="px-3 py-2.5 text-[12px] font-semibold">{name}</p>
    </div>
  )
}

/** A small badge with an icon and one line. */
export function Badge({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className="site-chip site-chip--still">
      <span className="site-chip-icon">{icon}</span>
      <span className="whitespace-nowrap text-[13px] font-semibold">{text}</span>
    </span>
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
        <MacroBar row label={t('nutrition.proteinShort')} value={118} target={160} color={MACRO_COLORS.protein} />
        <MacroBar row label={t('nutrition.carbsShort')} value={170} target={250} color={MACRO_COLORS.carbs} />
        <MacroBar row label={t('nutrition.fatShort')} value={48} target={70} color={MACRO_COLORS.fat} />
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
      <p className="font-display mt-1 text-3xl leading-none">{num(78.4)} <span className="text-sm font-normal text-muted">kg</span></p>
      <Sparkline values={[80, 79.8, 79.9, 79.5, 79.2, 79.3, 78.9, 78.7, 78.4]} width={260} height={56} className="mt-3 w-full" />
    </div>
  )
}
