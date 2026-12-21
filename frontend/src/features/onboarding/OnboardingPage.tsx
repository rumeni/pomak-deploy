import { BmiPreview } from '../progress/BmiPreview'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DateOfBirthField } from '../../components/DateOfBirthField'
import { Button, ChoiceCards, Field, FormError, Segmented } from '../../components/ui'
import { api, errorMessage, type ScopedRequestConfig } from '../../lib/api'
import { applyOwnProfileResponse, patchOwnProfile, profileScope } from '../../lib/profileMutation'
import { useAuth } from '../../lib/auth'
import { formatDecimal, parseDecimal, toISODate } from '../../lib/format'
import type { Me, Profile } from '../../lib/types'
import { uuid } from '../../lib/uuid'
import { LanguageMenu } from '../../components/LanguageMenu'
import { SpaceSwitch } from '../coach/SpaceSwitch'
import { athleteToday } from '../progress/streakModel'
import { STREAK } from '../progress/streakApi'

type Tracking = 'training' | 'nutrition' | 'both'
type Step = 'tracking' | 'body' | 'training'

const STEP_KEY = 'pomak.onboarding-step:'

/** The step this account reached on this device, the first one when none. */
function savedStep(ownerId: string | undefined): Step {
  try {
    const value = ownerId ? localStorage.getItem(STEP_KEY + ownerId) : null
    return value === 'body' || value === 'training' ? value : 'tracking'
  } catch {
    return 'tracking'
  }
}

function rememberStep(ownerId: string | undefined, step: Step | null) {
  if (!ownerId) return
  try {
    if (step && step !== 'tracking') localStorage.setItem(STEP_KEY + ownerId, step)
    else localStorage.removeItem(STEP_KEY + ownerId)
  } catch {
    // Without storage a reload starts over; what was entered is still saved on the account.
  }
}

/** The tracking choice already saved on the account (the first step stores it). */
function trackingOf(profile: Pick<Profile, 'tracks_training' | 'tracks_nutrition'> | undefined): Tracking {
  if (profile?.tracks_training && !profile.tracks_nutrition) return 'training'
  if (profile?.tracks_nutrition && !profile.tracks_training) return 'nutrition'
  return 'both'
}

/**
 * Početno podešavanje posle registracije. Svaki korak se čuva odmah, pa zatvaranje
 * aplikacije usred podešavanja ne briše već unete podatke.
 */
export function OnboardingPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const queryClient = useQueryClient()
  // A reload (or coming back later) resumes at the step reached: every step is already saved.
  // (Nutrition only has no training step: resume at the body step then.)
  const [step, setStepState] = useState<Step>(() => {
    const saved = savedStep(me?.id)
    return saved === 'training' && trackingOf(me?.profile) === 'nutrition' ? 'body' : saved
  })
  const setStep = (value: Step) => {
    setStepState(value)
    rememberStep(me?.id, value)
  }
  const [tracking, setTracking] = useState<Tracking>(() => trackingOf(me?.profile))

  const saveProfile = async (profile: Partial<Profile>) => {
    if (!me) throw new Error('Authentication changed')
    const scope = profileScope(me.id)
    const data = await patchOwnProfile(me.id, profile, scope)
    if (!data) throw new Error('Authentication changed')
    applyOwnProfileResponse(queryClient, scope, data, profile)
  }

  const finish = useMutation({
    meta: { success: 'toast.profileReady' },
    mutationFn: async (ownerId: string) => {
      const scope = profileScope(ownerId)
      const config: ScopedRequestConfig = { __pomakScope: scope }
      const { data } = await api.post<Me>('/auth/me/onboarding/complete/', {}, config)
      return { data, scope }
    },
    onSuccess: ({ data, scope }) => {
      rememberStep(data.id, null)
      applyOwnProfileResponse(queryClient, scope, data, { onboarding_completed_at: data.profile.onboarding_completed_at })
    },
  })

  const coach = !!me?.profile.is_coach
  const tracksTraining = tracking !== 'nutrition'
  const steps: Step[] = tracksTraining ? ['tracking', 'body', 'training'] : ['tracking', 'body']
  const position = steps.indexOf(step) + 1

  const next = () => {
    const following = steps[steps.indexOf(step) + 1]
    if (following) setStep(following)
    else if (me) finish.mutate(me.id)
  }

  return (
    <div className="pt-safe pb-safe flex min-h-full">
      <main className="mx-auto flex w-full max-w-md flex-col px-5 py-8">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-brand">
            {t(coach ? 'onboarding.personalStepOf' : 'onboarding.stepOf', { current: position, total: steps.length })}
          </p>
          {/* A coach got here by opening the personal space: the way back stays in reach. */}
          {coach ? <SpaceSwitch /> : <LanguageMenu />}
        </div>
        {coach && step === 'tracking' && <p className="mt-4 rounded-2xl bg-brand-soft p-3 text-sm text-brand-dark">{t('onboarding.personalIntro')}</p>}
        {step === 'tracking' && (
          <TrackingStep
            value={tracking}
            onChange={setTracking}
            onSubmit={async () => {
              await saveProfile({ tracks_training: tracking !== 'nutrition', tracks_nutrition: tracking !== 'training' })
              next()
            }}
          />
        )}
        {step === 'body' && me && (
          <BodyStep profile={me.profile} forNutrition={tracking !== 'training'} saveProfile={saveProfile} onDone={next} />
        )}
        {step === 'training' && me && <TrainingStep ownerId={me.id} profile={me.profile} saveProfile={saveProfile} onDone={next} />}
        <FormError message={finish.isError ? errorMessage(finish.error) : null} />
      </main>
    </div>
  )
}

function StepLayout({ title, text, children, actions }: { title: string; text: string; children: ReactNode; actions: ReactNode }) {
  return (
    <>
      <h1 className="mt-2 text-2xl font-bold">{title}</h1>
      <p className="mt-1 text-muted">{text}</p>
      <div className="mt-6 flex flex-col gap-4">{children}</div>
      <div className="mt-auto flex flex-col gap-3 pt-8">{actions}</div>
    </>
  )
}

/** Greška u unosu; nosi ključ prevoda poruke (npr. onboarding.invalidHeight). */
class InputError extends Error {}

function useStepSubmit(action: () => Promise<void>) {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const run = async () => {
    setError(null)
    setPending(true)
    try {
      await action()
    } catch (e) {
      setError(e instanceof InputError ? t(e.message) : errorMessage(e))
    } finally {
      setPending(false)
    }
  }
  return { run, error, pending }
}

function StepActions({
  submit,
  submitLabel,
  onSkip,
}: {
  submit: ReturnType<typeof useStepSubmit>
  submitLabel: string
  onSkip?: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <FormError message={submit.error} />
      <Button onClick={submit.run} disabled={submit.pending}>
        {submit.pending ? t('common.saving') : submitLabel}
      </Button>
      {onSkip && (
        <Button variant="ghost" onClick={onSkip} disabled={submit.pending}>
          {t('common.skipForNow')}
        </Button>
      )}
    </>
  )
}

function TrackingStep({ value, onChange, onSubmit }: { value: Tracking; onChange: (v: Tracking) => void; onSubmit: () => Promise<void> }) {
  const { t } = useTranslation()
  const submit = useStepSubmit(onSubmit)
  const options: { value: Tracking; title: string; text: string }[] = [
    { value: 'both', title: t('onboarding.trackBoth'), text: t('onboarding.trackBothText') },
    { value: 'training', title: t('onboarding.trackTraining'), text: t('onboarding.trackTrainingText') },
    { value: 'nutrition', title: t('onboarding.trackNutrition'), text: t('onboarding.trackNutritionText') },
  ]
  return (
    <StepLayout
      title={t('onboarding.trackingTitle')}
      text={t('onboarding.trackingText')}
      actions={<StepActions submit={submit} submitLabel={t('common.continue')} />}
    >
      <ChoiceCards name="tracking" legend={t('onboarding.trackingLegend')} options={options} value={value} onChange={onChange} />
    </StepLayout>
  )
}

function BodyStep({
  profile,
  forNutrition,
  saveProfile,
  onDone,
}: {
  profile: Profile
  forNutrition: boolean
  saveProfile: (p: Partial<Profile>) => Promise<void>
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [sex, setSex] = useState<Profile['sex']>(profile.sex)
  const [birthDate, setBirthDate] = useState(profile.birth_date ?? '')
  const [height, setHeight] = useState(profile.height_cm ? formatDecimal(Number(profile.height_cm)) : '')
  const [weight, setWeight] = useState('')
  // Isti ID pri ponovnom pokušaju: server neće upisati težinu dva puta.
  const weightId = useRef(uuid())

  const submit = useStepSubmit(async () => {
    const heightCm = height ? parseDecimal(height) : null
    const weightKg = weight ? parseDecimal(weight) : null
    if (height && heightCm === null) throw new InputError('onboarding.invalidHeight')
    if (weight && weightKg === null) throw new InputError('onboarding.invalidWeight')

    await saveProfile({ sex, birth_date: birthDate || null, height_cm: heightCm === null ? null : String(heightCm) })
    if (weightKg !== null) {
      await api.post('/progress/measurements/', {
        id: weightId.current,
        kind: 'weight',
        value: String(weightKg),
        measured_on: toISODate(new Date()),
      })
    }
    onDone()
  })

  return (
    <StepLayout
      title={t('onboarding.bodyTitle')}
      text={forNutrition ? t('onboarding.bodyTextNutrition') : t('onboarding.bodyTextTraining')}
      actions={<StepActions submit={submit} submitLabel={t('common.continue')} onSkip={onDone} />}
    >
      <Segmented
        legend={t('onboarding.sex')}
        options={[
          { value: 'male', label: t('onboarding.male') },
          { value: 'female', label: t('onboarding.female') },
        ]}
        value={sex}
        onChange={setSex}
      />
      <DateOfBirthField value={birthDate} onChange={setBirthDate} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('onboarding.heightCm')} name="height" inputMode="decimal" placeholder={t('onboarding.heightExample')} value={height} onChange={(e) => setHeight(e.target.value)} />
        <Field label={t('onboarding.weightKg')} name="weight" inputMode="decimal" placeholder={t('onboarding.weightExample')} value={weight} onChange={(e) => setWeight(e.target.value)} />
      </div>
      <BmiPreview weightKg={parseDecimal(weight)} heightCm={parseDecimal(height)} birthDate={birthDate} />
    </StepLayout>
  )
}

function TrainingStep({
  ownerId,
  profile,
  saveProfile,
  onDone,
}: {
  ownerId: string
  profile: Profile
  saveProfile: (p: Partial<Profile>) => Promise<void>
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [experience, setExperience] = useState<Profile['training_experience']>(profile.training_experience)
  const [perWeek, setPerWeek] = useState(profile.weekly_workouts_target ? String(profile.weekly_workouts_target) : '')

  const queryClient = useQueryClient()
  const submit = useStepSubmit(async () => {
    await saveProfile({ training_experience: experience, weekly_workouts_target: perWeek ? Number(perWeek) : null })
    // Workouts a week asked here is the weekly goal Progress tracks: start it now rather than asking
    // for the same number again there. It can be changed or stopped on Progress.
    if (perWeek) {
      const config: ScopedRequestConfig = { __pomakScope: profileScope(ownerId) }
      await api.put('/progress/weekly-goal/', { target: Number(perWeek), today: athleteToday() }, config)
      await queryClient.invalidateQueries({ queryKey: STREAK })
    }
    onDone()
  })

  return (
    <StepLayout
      title={t('onboarding.trainingTitle')}
      text={t('onboarding.trainingText')}
      actions={<StepActions submit={submit} submitLabel={t('onboarding.finish')} onSkip={onDone} />}
    >
      <Segmented
        legend={t('onboarding.experience')}
        options={[
          { value: 'beginner', label: t('onboarding.beginner') },
          { value: 'intermediate', label: t('onboarding.intermediate') },
          { value: 'advanced', label: t('onboarding.advanced') },
        ]}
        value={experience}
        onChange={setExperience}
      />
      {experience && <p className="text-sm text-muted">{t(`target.experienceText_${experience}`)}</p>}
      <p className="text-xs text-muted">{t('target.experienceContinuity')}</p>
      <Segmented
        legend={t('onboarding.perWeek')}
        options={['2', '3', '4', '5', '6'].map((n) => ({ value: n, label: n }))}
        value={perWeek}
        onChange={setPerWeek}
      />
      <p className="text-xs text-muted">{t('onboarding.perWeekHint')}</p>
    </StepLayout>
  )
}
