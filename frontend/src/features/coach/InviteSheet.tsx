import { Capacitor } from '@capacitor/core'
import { Share } from '@capacitor/share'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import {
  useCoachInvitation, useCreateCoachInvite, useLabelCoachInvite, useRenewCoachInvite, useRevokeCoachInvite,
  type CoachInvitation,
} from './api'
import { inviteTimeLeft, pickShownInvitation } from './inviteState'
import { formatInviteCode, inviteLink, qrModules, qrPath } from './workspace'

/** The public web app: the Android app runs on https://localhost, which a client cannot open. */
function webOrigin(): string {
  if (!Capacitor.isNativePlatform()) return window.location.origin
  return (import.meta.env.VITE_WEB_URL as string | undefined) ?? 'https://pomak-web.vercel.app'
}

/**
 * "Add a client": opens straight on a ready invitation (the newest waiting one, or a new one),
 * shown as a QR code, a short code and a link to share. Watches it while open, so the coach sees
 * at once who accepted.
 */
export function InviteSheet({ invitations, initialId, onClose }: {
  invitations: CoachInvitation[]
  initialId?: string | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const create = useCreateCoachInvite()
  const [currentId, setCurrentId] = useState<string | null>(() => initialId ?? pickShownInvitation(invitations)?.id ?? null)
  const started = useRef(false)

  const makeNew = (label = '') => create.mutate(label, { onSuccess: (invite) => setCurrentId(invite.id) })
  useEffect(() => {
    // Nothing to show yet: make one at once (a ref, not state, so StrictMode does not make two).
    if (currentId || started.current) return
    started.current = true
    create.mutate('', { onSuccess: (invite) => setCurrentId(invite.id) })
  }, [currentId, create])

  const others = invitations.filter((i) => i.id !== currentId && i.code)
  return (
    <BottomSheet label={t('coachSpace.invite.title')} title={t('coachSpace.invite.title')} onClose={onClose}>
      {currentId ? (
        <InviteDetails key={currentId} id={currentId} fallback={invitations.find((i) => i.id === currentId) ?? create.data ?? null}
          onReplace={setCurrentId} onAnother={makeNew} creating={create.isPending} createError={create.error ? errorMessage(create.error) : null} onClose={onClose} />
      ) : create.isError ? (
        <div className="mt-4 flex flex-col gap-3">
          <FormError message={errorMessage(create.error)} />
          <Button onClick={() => makeNew()} disabled={create.isPending}>{t('common.retry')}</Button>
        </div>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-3" role="status">
          <div className="size-56 animate-pulse rounded-3xl bg-card" aria-hidden />
          <p className="text-sm text-muted">{t('coachSpace.invite.creating')}</p>
        </div>
      )}
      {others.length > 0 && (
        <details className="mt-5 border-t border-line pt-3">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t('coachSpace.invite.others', { count: others.length })}</summary>
          <ul className="mt-1 flex flex-col gap-2">
            {others.map((invite) => (
              <li key={invite.id}>
                <button type="button" onClick={() => setCurrentId(invite.id)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 text-left">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{invite.label || t('coachSpace.invite.unnamed')}</span>
                    <span className="block font-mono text-xs text-muted">{formatInviteCode(invite.code)}</span>
                  </span>
                  <span className="shrink-0 text-sm text-muted">{t('coachSpace.invite.show')} ›</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </BottomSheet>
  )
}

function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

function InviteDetails({ id, fallback, onReplace, onAnother, creating, createError, onClose }: {
  id: string
  fallback: CoachInvitation | null
  onReplace: (id: string) => void
  onAnother: (label?: string) => void
  creating: boolean
  createError: string | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const live = useCoachInvitation(id)
  const renew = useRenewCoachInvite()
  const revoke = useRevokeCoachInvite()
  const now = useNow(15_000)
  const invite = live.data ?? fallback
  if (!invite) {
    return live.isError
      ? <div className="mt-4 flex flex-col gap-3"><FormError message={errorMessage(live.error)} /><Button onClick={() => onAnother()} disabled={creating}>{t('coachSpace.invite.newCode')}</Button></div>
      : <div className="mx-auto mt-4 size-56 animate-pulse rounded-3xl bg-card" aria-hidden />
  }
  const left = inviteTimeLeft(invite.expires_at, now)
  const state = invite.status === 'used' || invite.status === 'revoked' ? invite.status : left ? 'pending' : 'expired'
  const replace = () => {
    if (state === 'revoked') onAnother(invite.label)
    else renew.mutate(invite.id, { onSuccess: (fresh) => onReplace(fresh.id), onError: () => void live.refetch() })
  }

  if (state === 'used') {
    return (
      <div className="mt-4 flex flex-col items-center gap-3 text-center" role="status" aria-live="polite">
        <span className="join-success-mark flex size-20 items-center justify-center rounded-full bg-accent text-white" aria-hidden>
          <svg viewBox="0 0 24 24" className="size-10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5L20 7" /></svg>
        </span>
        <p className="text-xl font-bold">{t('coachSpace.invite.acceptedTitle', { name: invite.client?.name ?? t('coachSpace.invite.someone') })}</p>
        <p className="text-sm text-muted">{t('coachSpace.invite.acceptedText')}</p>
        <div className="mt-2 grid w-full gap-2">
          {invite.client && (
            <Button onClick={() => { onClose(); navigate(`/trener/klijenti/${invite.client!.id}`) }}>{t('coachSpace.invite.openClient')}</Button>
          )}
          <Button variant="secondary" disabled={creating} onClick={() => onAnother()}>{t('coachSpace.invite.inviteAnother')}</Button>
        </div>
      </div>
    )
  }

  if (state !== 'pending' || !invite.code) {
    return (
      <div className="mt-4 flex flex-col items-center gap-3 text-center" role="status">
        <p className="text-xl font-bold">{t(`coachSpace.invite.${state === 'pending' ? 'hidden' : state}Title`)}</p>
        <p className="text-sm text-muted">{t(`coachSpace.invite.${state === 'pending' ? 'hidden' : state}Text`)}</p>
        <FormError message={state === 'revoked' ? createError : renew.error ? errorMessage(renew.error) : null} />
        <Button className="w-full" disabled={renew.isPending || creating} onClick={replace}>{t('coachSpace.invite.newCode')}</Button>
      </div>
    )
  }

  const link = inviteLink(webOrigin(), invite.code)
  return (
    <div className="mt-3 flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-muted">{t('coachSpace.invite.scanHint')}</p>
      <QrCode text={link} />
      <p role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted">
        <span className="relative flex size-2" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-accent" />
        </span>
        {t('coachSpace.invite.waiting')} · {left!.hours > 0
          ? t('coachSpace.invite.validHours', { hours: left!.hours, minutes: left!.minutes })
          : t('coachSpace.invite.validMinutes', { minutes: Math.max(1, left!.minutes) })}
      </p>
      <CodeAndShare code={invite.code} link={link} />
      <LabelField key={invite.id} invite={invite} />
      <FormError message={renew.error ? errorMessage(renew.error) : revoke.error ? errorMessage(revoke.error) : null} />
      <div className="flex w-full justify-between gap-2">
        <Button variant="ghost" size="sm" disabled={renew.isPending || revoke.isPending} onClick={replace}>{t('coachSpace.invite.newCode')}</Button>
        <Button variant="ghost" size="sm" className="!text-danger" disabled={revoke.isPending || renew.isPending}
          onClick={() => revoke.mutate(invite.id, { onSuccess: () => void live.refetch() })}>
          {t('coachSpace.invite.revoke')}
        </Button>
      </div>
      <p className="text-xs text-muted">{t('coachSpace.invite.footnote')}</p>
    </div>
  )
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older WebViews: the selection way.
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand?.('copy') ?? false
    area.remove()
    return ok
  }
}

function CodeAndShare({ code, link }: { code: string; link: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async (what: 'code' | 'link') => {
    if (await copyText(what === 'code' ? formatInviteCode(code) : link)) setCopied(what)
  }
  const text = t('coachSpace.invite.shareText', { code: formatInviteCode(code) })
  const share = async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title: 'POMAK', text, url: link, dialogTitle: t('coachSpace.invite.share') })
        return
      }
      if (navigator.share) {
        await navigator.share({ title: 'POMAK', text, url: link })
        return
      }
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (error instanceof Error && /cancel/i.test(error.message)) return
    }
    await copy('link')
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <button type="button" onClick={() => void copy('code')} aria-label={t('coachSpace.invite.copyCodeAria', { code: formatInviteCode(code) })}
        className="group flex min-h-16 w-full flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-card px-4 py-2 active:bg-brand-soft">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">{t('coachSpace.invite.codeLabel')}</span>
        <span className="font-mono text-3xl font-bold tracking-[0.18em]">{formatInviteCode(code)}</span>
        <span className="text-xs text-muted" aria-live="polite">{copied === 'code' ? `✓ ${t('coachSpace.invite.copied')}` : t('coachSpace.invite.tapToCopy')}</span>
      </button>
      <Button className="w-full" onClick={() => void share()}>
        <span className="inline-flex items-center gap-2"><ShareIcon />{t('coachSpace.invite.share')}</span>
      </Button>
      <Button variant="secondary" className="w-full" onClick={() => void copy('link')}>
        {copied === 'link' ? `✓ ${t('coachSpace.invite.copied')}` : t('coachSpace.invite.copyLink')}
      </Button>
    </div>
  )
}

/** "For whom": the coach's own note (shown under Invited); saved when leaving the field. */
function LabelField({ invite }: { invite: CoachInvitation }) {
  const { t } = useTranslation()
  const save = useLabelCoachInvite(invite.id)
  const [value, setValue] = useState(invite.label ?? '')
  const commit = () => {
    const label = value.trim()
    if (label !== (invite.label ?? '')) save.mutate(label)
  }
  return (
    <label className="flex w-full flex-col gap-1 text-left text-sm">
      <span className="font-semibold">{t('coachSpace.invite.label')} <span className="font-normal text-muted">({t('common.optional')})</span></span>
      <input value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        placeholder={t('coachSpace.invite.labelPlaceholder')} autoComplete="off" enterKeyHint="done"
        className="app-input min-h-12 rounded-2xl border border-line bg-card px-4 outline-none focus:border-brand" />
      {save.isSuccess && !save.isPending && <span className="text-xs text-muted">✓ {t('coachSpace.invite.labelSaved')}</span>}
      {save.isError && <span className="text-xs text-danger">{errorMessage(save.error)}</span>}
    </label>
  )
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" />
    </svg>
  )
}

/** QR code drawn as one SVG path; works offline, no image service involved. Always dark on white. */
export function QrCode({ text }: { text: string }) {
  const { t } = useTranslation()
  const [modules, setModules] = useState<boolean[][] | null>(null)
  useEffect(() => {
    let alive = true
    void qrModules(text).then((m) => { if (alive) setModules(m) }, () => { if (alive) setModules([]) })
    return () => { alive = false }
  }, [text])
  if (!modules) return <div className="size-56 animate-pulse rounded-3xl bg-card" aria-hidden />
  if (!modules.length) return null
  const size = modules.length + 4
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="size-56 max-w-full rounded-3xl bg-white p-1 shadow-sm ring-1 ring-line" role="img" aria-label={t('coachSpace.invite.qrAria')} shapeRendering="crispEdges">
      <path d={qrPath(modules)} fill="#000" />
    </svg>
  )
}
