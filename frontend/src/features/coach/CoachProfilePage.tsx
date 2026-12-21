import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { Button, Card, ChoiceCards, Field, FormError, ScreenHeader } from '../../components/ui'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { applyOwnProfileResponse, patchOwnProfile, profileScope } from '../../lib/profileMutation'
import { PictureError, shrinkPicture, useCoachPhoto } from './pictures'
import { useCoachProfile, useSaveCoachProfile, type CoachCard, type CoachProfile, type CoachProfileInput, type Specialty, type WorkMode } from './api'
import { CoachCardView } from './CoachCardView'
import { CoachLocationMap } from './CoachLocationMap'
import { ReceivedReviews } from './CoachReviews'
import { useMyServices } from './servicesApi'
import { AvailabilityEditor } from './AvailabilityBadge'
import { ShareProfileSheet } from './ShareProfile'
import { MarketingKitButton } from './MarketingKit'
import { CoachStatsCard } from './CoachStats'
import { ReceivedResultsCard } from './CoachResults'
import { currentPoint, publicPoint, SERBIA, type Point } from './geo'

type Draft = {
  years_experience: string
  specialties: Specialty[]
  work_mode: WorkMode | ''
  gym_name: string
  city: string
  address: string
  location: Point | null
  qualifications: string
  bio: string
}

function toDraft(p: CoachProfile): Draft {
  return {
    years_experience: p.years_experience == null ? '' : String(p.years_experience),
    specialties: p.specialties,
    work_mode: p.work_mode,
    gym_name: p.gym_name,
    city: p.city,
    address: p.address,
    location: publicPoint(p.public_latitude, p.public_longitude),
    qualifications: p.qualifications,
    bio: p.bio,
  }
}

function draftCard(d: Draft): Omit<CoachCard, 'id' | 'name'> {
  const input = toInput(d)
  return {
    years_experience: input.years_experience ?? null,
    specialties: d.specialties,
    work_mode: d.work_mode,
    gym_name: input.gym_name ?? '',
    city: input.city ?? '',
    address: input.address ?? '',
    qualifications: input.qualifications ?? '',
    bio: input.bio ?? '',
  }
}

function toInput(d: Draft): CoachProfileInput {
  const years = d.years_experience.trim() === '' ? null : Number(d.years_experience)
  return {
    years_experience: years != null && Number.isInteger(years) && years >= 0 ? years : null,
    specialties: d.specialties,
    work_mode: d.work_mode,
    gym_name: d.gym_name.trim(),
    city: d.city.trim(),
    address: d.address.trim(),
    public_latitude: d.work_mode === 'online' ? null : d.location?.lat ?? null,
    public_longitude: d.work_mode === 'online' ? null : d.location?.lon ?? null,
    qualifications: d.qualifications.trim(),
    bio: d.bio.trim(),
  }
}

/**
 * The coach's starting questions (three short steps, shown once) and, later, the same answers
 * as an editable profile. This is what a client sees before accepting an invitation.
 */
/** The coach's own picture: shrunk on the device, re-encoded on the server, shown on his card. */
function PhotoControls({ hasPhoto }: { hasPhoto: boolean }) {
  const { t } = useTranslation()
  const { upload, remove } = useCoachPhoto()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<'photoSaved' | 'photoRemoved' | null>(null)
  const pick = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setNotice(null)
    upload.reset()
    remove.reset()
    try {
      upload.mutate(await shrinkPicture(file, 1024), { onSuccess: () => setNotice('photoSaved') })
    } catch (e) {
      setError(e instanceof PictureError ? t(e.message) : errorMessage(e))
    }
  }
  const busy = upload.isPending || remove.isPending
  return (
    <div className="mt-3 flex flex-col gap-2">
      <FormError message={error ?? (upload.error ? errorMessage(upload.error) : remove.error ? errorMessage(remove.error) : null)} />
      <div className="flex flex-wrap gap-2">
        <label className={`app-button inline-flex min-h-10 cursor-pointer items-center bg-brand-soft px-4 text-sm text-brand-dark ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          {upload.isPending ? t('common.saving') : hasPhoto ? t('coachSpace.profile.changePhoto') : t('coachSpace.profile.addPhoto')}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {hasPhoto && <Button size="sm" variant="ghost" className="text-danger" disabled={busy} onClick={() => { setError(null); setNotice(null); upload.reset(); remove.reset(); remove.mutate(undefined, { onSuccess: () => setNotice('photoRemoved') }) }}>{t('coachSpace.profile.removePhoto')}</Button>}
      </div>
      {notice && !busy && !error && <ActionFeedback message={t(`coachSpace.profile.${notice}`)} onDismiss={() => setNotice(null)} />}
    </div>
  )
}

export function CoachProfilePage({ onboarding = false }: { onboarding?: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const profile = useCoachProfile()
  if (profile.isLoading) return <p className="p-6 text-muted">{t('common.loading')}</p>
  if (profile.isError || !profile.data) {
    return (
      <div className="p-4">
        <Card>
          <FormError message={t('errors.loadFailed')} />
          <Button variant="secondary" className="mt-3" onClick={() => void profile.refetch()}>{t('common.retry')}</Button>
        </Card>
      </div>
    )
  }
  return onboarding || !profile.data.completed_at
    ? <Wizard profile={profile.data} onDone={() => navigate('/trener', { replace: true })} />
    : <EditProfile profile={profile.data} />
}

const STEPS = 3

/**
 * Where the starting questions resume: each step is saved on "Next", so a reload (or coming back
 * later) opens the first step whose required answers are still missing.
 */
function firstOpenStep(p: CoachProfile): number {
  if (p.years_experience == null || !p.specialties.length) return 0
  if (!p.work_mode || (p.work_mode !== 'online' && !p.city.trim())) return 1
  return 2
}

function Wizard({ profile, onDone }: { profile: CoachProfile; onDone: () => void }) {
  const { t } = useTranslation()
  const save = useSaveCoachProfile()
  const [step, setStep] = useState(() => firstOpenStep(profile))
  const [draft, setDraft] = useState(() => toDraft(profile))
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  // The name clients see on the invitation; without one they would see part of the email address.
  const { me } = useAuth()
  const queryClient = useQueryClient()
  const [name, setName] = useState(me?.profile.display_name ?? '')
  const [savingName, setSavingName] = useState(false)

  const stepError = (): string | null => {
    const input = toInput(draft)
    if (step === 0 && !name.trim()) return t('coachSpace.profile.errors.name')
    if (step === 0 && input.years_experience == null) return t('coachSpace.profile.errors.years')
    if (step === 0 && !draft.specialties.length) return t('coachSpace.profile.errors.specialties')
    if (step === 1 && !draft.work_mode) return t('coachSpace.profile.errors.workMode')
    if (step === 1 && draft.work_mode !== 'online' && !draft.city.trim()) return t('coachSpace.profile.errors.city')
    return null
  }

  const next = async (event: FormEvent) => {
    event.preventDefault()
    const problem = stepError()
    setError(problem)
    if (problem) return
    if (step === 0 && me && name.trim() !== me.profile.display_name) {
      setSavingName(true)
      try {
        const scope = profileScope(me.id)
        const profile = { display_name: name.trim() }
        const data = await patchOwnProfile(me.id, profile, scope)
        if (data) applyOwnProfileResponse(queryClient, scope, data, profile)
      } catch (cause) {
        setError(errorMessage(cause))
        return
      } finally {
        setSavingName(false)
      }
    }
    if (step < STEPS - 1) {
      // Saved without completing: the answers survive a reload, and the coach space still waits
      // for the last step before it opens.
      try {
        await save.mutateAsync(toInput(draft))
      } catch (cause) {
        setError(errorMessage(cause))
        return
      }
      return setStep(step + 1)
    }
    save.mutate({ ...toInput(draft), complete: true }, { onSuccess: onDone })
  }

  return (
    <main className="pt-safe mx-auto flex min-h-full max-w-md flex-col gap-4 px-5 py-6">
      <div>
        <p className="text-sm font-semibold text-muted">{t('coachSpace.profile.step', { current: step + 1, total: STEPS })}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{t(`coachSpace.profile.wizard.${step}.title`)}</h1>
        <p className="mt-1 text-muted">{t(`coachSpace.profile.wizard.${step}.text`)}</p>
      </div>
      {step === 0 && (
        // Before the first invitation: what it needs, and what the client sees (and does not).
        <div className="rounded-2xl bg-brand-soft p-4 text-sm text-brand-dark">
          <p className="font-semibold">{t('coachSpace.profile.intro.title')}</p>
          <p className="mt-1">{t('coachSpace.profile.intro.needed')}</p>
          <p className="mt-1">{t('coachSpace.profile.intro.sees')}</p>
        </div>
      )}
      <form className="flex flex-col gap-4" onSubmit={(event) => void next(event)} noValidate>
        {step === 0 && <Field label={t('coachSpace.profile.name')} name="display_name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
        {step === 0 && <ExperienceFields draft={draft} set={set} />}
        {step === 1 && <WhereFields draft={draft} set={set} />}
        {step === 2 && <AboutFields draft={draft} set={set} />}
        <FormError message={error ?? (save.error ? errorMessage(save.error) : null)} />
        <div className="flex gap-2">
          {step > 0 && <Button type="button" variant="secondary" onClick={() => { setError(null); setStep(step - 1) }}>{t('common.back')}</Button>}
          <Button className="flex-1" disabled={save.isPending || savingName}>
            {step < STEPS - 1 ? t('common.continue') : save.isPending ? t('common.saving') : t('coachSpace.profile.finish')}
          </Button>
        </div>
      </form>
    </main>
  )
}

function EditProfile({ profile }: { profile: CoachProfile }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const save = useSaveCoachProfile()
  const [draft, setDraft] = useState(() => toDraft(profile))
  const set = (patch: Partial<Draft>) => {
    if (save.isSuccess) save.reset()
    setDraft((d) => ({ ...d, ...patch }))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!save.isPending) save.mutate(toInput(draft))
  }
  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={t('coachSpace.profile.title')} onBack={() => navigate('/trener')} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4">
        <Card title={t('coachSpace.profile.preview')}>
          <p className="mb-3 text-sm text-muted">{t('coachSpace.profile.previewHint')}</p>
          <CoachCardView coach={{ id: profile.id ?? '', name: profile.name, ...draftCard(draft), photo: profile.photo ?? null }} />
          <PhotoControls hasPhoto={!!profile.photo} />
        </Card>
        <DirectorySettings profile={profile} />
        {profile.listed && <CoachStatsCard />}
        {profile.listed && <ReceivedResultsCard />}
        <PriceListLink />
        <ReceivedReviews />
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <Card><div className="flex flex-col gap-4"><ExperienceFields draft={draft} set={set} /></div></Card>
          <Card><div className="flex flex-col gap-4"><WhereFields draft={draft} set={set} /></div></Card>
          <Card><div className="flex flex-col gap-4"><AboutFields draft={draft} set={set} /></div></Card>
          <FormError message={save.error ? errorMessage(save.error) : null} />
          {save.isSuccess && !save.isPending && <ActionFeedback message={t('coachSpace.profile.saved')} floating onDismiss={save.reset} />}
          <Button disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        </form>
        <Link to="/profil" className="app-card flex items-center justify-between !p-4 font-semibold">
          {t('coachSpace.profile.account')} <span className="text-muted" aria-hidden>›</span>
        </Link>
      </div>
    </div>
  )
}

/** Whether athletes find this coach in "Find a coach", and whether new requests are possible. Saved at once. */
function DirectorySettings({ profile }: { profile: CoachProfile }) {
  const { t } = useTranslation()
  const save = useSaveCoachProfile()
  const listed = !!profile.listed
  const availability = {
    status: profile.availability ?? (profile.accepting_clients === false ? 'closed' as const : 'open' as const),
    open_spots: profile.open_spots ?? null, note: profile.availability_note ?? '',
  }
  return (
    <Card title={t('coachSpace.directory.settingsTitle')}>
      <div className="flex flex-col gap-3">
        <Switch
          label={t('coachSpace.directory.listed')}
          text={t('coachSpace.directory.listedText')}
          checked={listed}
          disabled={save.isPending}
          onChange={(value) => save.mutate({ listed: value })}
        />
        {listed && (
          <AvailabilityEditor key={`${availability.status}|${availability.open_spots}|${availability.note}`} value={availability} saving={save.isPending} error={null} onSave={(patch) => save.mutate(patch)} />
        )}
        {listed && profile.completed_at && profile.id && <ShareOwnProfile coachId={profile.id} name={profile.name} />}
        {listed && profile.completed_at && profile.id && <MarketingKitButton coachId={profile.id} />}
        <p className="text-xs text-muted">{t('coachSpace.directory.privacy')}</p>
        <FormError message={save.error ? errorMessage(save.error) : null} />
        {save.isSuccess && !save.isPending && <ActionFeedback message={t('coachSpace.profile.settingsSaved')} onDismiss={save.reset} />}
      </div>
    </Card>
  )
}

/** The coach's own public link, to send to people who are not in the app yet. */
function ShareOwnProfile({ coachId, name }: { coachId: string; name: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" className="w-full" onClick={() => setOpen(true)}>{t('coachSpace.share.own')}</Button>
      {open && <ShareProfileSheet coachId={coachId} name={name} own onClose={() => setOpen(false)} />}
    </>
  )
}

function Switch({ label, text, checked, disabled, onChange }: { label: string; text: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl text-left disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted">{text}</span>
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line'}`} aria-hidden>
        <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  )
}

type FieldsProps = { draft: Draft; set: (patch: Partial<Draft>) => void }

const SPECIALTIES: Specialty[] = ['strength', 'hypertrophy', 'weight_loss', 'general_fitness', 'beginners', 'mobility', 'injury_recovery', 'sport', 'seniors', 'women', 'conditioning', 'pilates']

function ExperienceFields({ draft, set }: FieldsProps) {
  const { t } = useTranslation()
  return (
    <>
      <Field
        label={t('coachSpace.profile.years')}
        name="years_experience"
        type="number"
        inputMode="numeric"
        min={0}
        max={60}
        value={draft.years_experience}
        onChange={(e) => set({ years_experience: e.target.value.replace(/[^\d]/g, '').slice(0, 2) })}
      />
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">{t('coachSpace.profile.specialties')}</legend>
        <div className="flex flex-wrap gap-2">
          {SPECIALTIES.map((value) => {
            const on = draft.specialties.includes(value)
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => set({ specialties: on ? draft.specialties.filter((s) => s !== value) : [...draft.specialties, value] })}
                className={`min-h-11 rounded-full border-2 px-4 text-sm font-medium ${on ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-card'}`}
              >
                {t(`coachSpace.specialty.${value}`)}
              </button>
            )
          })}
        </div>
      </fieldset>
    </>
  )
}

function WhereFields({ draft, set }: FieldsProps) {
  const { t } = useTranslation()
  return (
    <>
      <ChoiceCards<WorkMode>
        name="work_mode"
        legend={t('coachSpace.profile.workMode')}
        value={draft.work_mode}
        onChange={(work_mode) => set({ work_mode, ...(work_mode === 'online' ? { location: null } : {}) })}
        options={(['in_person', 'online', 'both'] as const).map((value) => ({ value, title: t(`coachSpace.workMode.${value}`) }))}
      />
      <Field label={`${t('coachSpace.profile.gym')} (${t('common.optional')})`} name="gym_name" maxLength={120} value={draft.gym_name} onChange={(e) => set({ gym_name: e.target.value, location: null })} />
      <Field
        label={draft.work_mode === 'online' ? `${t('coachSpace.profile.city')} (${t('common.optional')})` : t('coachSpace.profile.city')}
        name="city" maxLength={80} autoComplete="address-level2" value={draft.city} onChange={(e) => set({ city: e.target.value, location: null })}
      />
      <Field label={`${t('coachSpace.profile.address')} (${t('common.optional')})`} name="address" maxLength={160} value={draft.address} onChange={(e) => set({ address: e.target.value, location: null })} />
      {(draft.work_mode === 'in_person' || draft.work_mode === 'both') && <PublicVenuePicker key={draft.city + '|' + draft.gym_name + '|' + draft.address} value={draft.location} onChange={(location) => set({ location })} />}
    </>
  )
}

export function PublicVenuePicker({ value, onChange }: { value: Point | null; onChange: (point: Point | null) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [center, setCenter] = useState(value ?? SERBIA)
  const [zoom, setZoom] = useState(value ? 15 : 7)
  const [version, setVersion] = useState(0)
  const [moving, setMoving] = useState(false)
  const movingRef = useRef(false)
  const updateMoving = (value: boolean) => { movingRef.current = value; setMoving(value) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'unavailable' | 'imprecise' | null>(null)
  const locate = async () => {
    setBusy(true)
    setError(null)
    try {
      setCenter(await currentPoint())
      setZoom(15)
      updateMoving(false)
      setVersion((v) => v + 1)
    } catch (failure) {
      setError(failure instanceof Error && failure.message === 'imprecise' ? 'imprecise' : 'unavailable')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
      <p className="font-semibold">{t('coachSpace.directory.publicVenue')}</p>
      <p className="text-xs text-muted">{t('coachSpace.directory.venuePrivacy')}</p>
      {value && <p className="text-sm text-brand-dark">{t('coachSpace.directory.pinSet')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" className="!px-3" disabled={busy} onClick={() => { updateMoving(false); setOpen(!open) }}>{t(open ? 'coachSpace.directory.closeMap' : 'coachSpace.directory.chooseVenue')}</Button>
        {value && <Button type="button" variant="ghost" disabled={busy} onClick={() => { onChange(null); setOpen(false) }}>{t('coachSpace.directory.removePin')}</Button>}
      </div>
      {open && <>
        <CoachLocationMap key={version} center={center} onCenterChange={setCenter} onMovingChange={updateMoving} picker initialZoom={zoom} />
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void locate()}>{t(busy ? 'coachSpace.directory.locating' : 'coachSpace.directory.useCurrentVenue')}</Button>
        {error && <p role="alert" className="text-sm text-danger">{t(error === 'imprecise' ? 'coachSpace.directory.locationImprecise' : 'coachSpace.directory.locationError')}</p>}
        <Button type="button" disabled={busy || moving} onClick={() => { if (movingRef.current || busy) return; onChange(publicPoint(center.lat, center.lon)); setOpen(false) }}>{t('coachSpace.directory.confirmVenue')}</Button>
      </>}
    </div>
  )
}

function AboutFields({ draft, set }: FieldsProps) {
  const { t } = useTranslation()
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="qualifications" className="text-sm font-medium">{t('coachSpace.profile.qualifications')} ({t('common.optional')})</label>
        <textarea id="qualifications" rows={3} maxLength={500} value={draft.qualifications} onChange={(e) => set({ qualifications: e.target.value })} className="w-full rounded-2xl border border-line bg-card p-3 outline-none focus:border-brand" />
        <p className="text-xs text-muted">{t('coachSpace.profile.qualificationsHint')}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="bio" className="text-sm font-medium">{t('coachSpace.profile.bio')} ({t('common.optional')})</label>
        <textarea id="bio" rows={4} maxLength={600} value={draft.bio} onChange={(e) => set({ bio: e.target.value })} className="w-full rounded-2xl border border-line bg-card p-3 outline-none focus:border-brand" />
      </div>
    </>
  )
}

/** The way to the price list, with how many services are in it and how many athletes see. */
function PriceListLink() {
  const { t } = useTranslation()
  const services = useMyServices()
  const all = services.data ?? []
  const shown = all.filter((s) => s.visible).length
  return (
    <Link to="/trener/cenovnik" className="app-card flex items-center justify-between gap-3 !p-4">
      <span className="min-w-0">
        <span className="block font-semibold">{t('coachSpace.pricing.manageTitle')}</span>
        <span className="block text-sm text-muted">
          {services.data ? (all.length ? t('coachSpace.pricing.summary', { count: all.length, shown }) : t('coachSpace.pricing.summaryEmpty')) : t('common.loading')}
        </span>
      </span>
      <span className="text-muted" aria-hidden>›</span>
    </Link>
  )
}
