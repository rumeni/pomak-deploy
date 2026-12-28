import { useTranslation } from 'react-i18next'
import { forwardRef, useContext, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'

import { chipColumns } from '../lib/chipColumns'
import { HeaderAccount } from './headerAccount'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const variants: Record<Variant, string> = {
  primary: 'bg-brand text-white active:bg-brand-dark disabled:opacity-50',
  secondary: 'bg-brand-soft text-brand-dark active:bg-line disabled:opacity-50',
  ghost: 'text-brand-dark active:bg-brand-soft',
  danger: 'bg-danger text-white active:opacity-90 disabled:opacity-50',
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'md' | 'sm' }) {
  const sizing = size === 'sm' ? 'min-h-10 px-4 text-sm' : 'min-h-12 px-5 text-base'
  return (
    <button
      className={`${sizing} app-button ${variant === 'primary' ? 'app-button-primary' : ''} ${variants[variant]} ${className}`}
      {...props}
    />
  )
}

export const Field = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; trailing?: ReactNode }
>(function Field({ label, error, id, trailing, ...props }, ref) {
  const inputId = id ?? props.name
  const input = (
    <input
      ref={ref}
      id={inputId}
      aria-invalid={!!error}
      className={`app-input min-h-12 w-full rounded-2xl border border-line bg-card px-4 text-base outline-none focus:border-brand aria-[invalid=true]:border-danger ${trailing ? 'pr-14' : ''}`}
      {...props}
    />
  )
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      {/* `trailing`: a button inside the field on the right (e.g. show the password). */}
      {trailing ? <div className="relative">{input}<div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div></div> : input}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
})

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`app-card ${className}`}>
      {title && <h2 className="mb-3 text-lg font-bold tracking-tight text-ink">{title}</h2>}
      {children}
    </section>
  )
}

/** Zaglavlje glavnog ekrana (taba): naslov i, desno, izbor jezika ili druga akcija. */
export function PageHeader({ title, subtitle, action, photo, compact }: { title: string; subtitle?: string; action?: ReactNode; photo?: string; compact?: boolean }) {
  return (
    <header className={`page-header flex items-start justify-between gap-3 ${photo ? 'page-header--photo' : ''}`}>
      {/* A real image, not a filtered CSS background: Android Chrome sometimes left that layer
          unpainted after returning to the tab, so the header showed as an empty dark box. */}
      {photo && <img src={photo} alt="" aria-hidden className="page-header-photo" decoding="async" draggable={false} />}
      <div className="min-w-0">
        <h1 className={`${compact ? 'page-header-compact' : 'text-3xl'} font-extrabold tracking-tight`}>{title}</h1>
        {subtitle && <p className="page-header-subtitle">{subtitle}</p>}
      </div>
      <HeaderActions action={action} />
    </header>
  )
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <Card className="text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-muted">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  )
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
      {message}
    </p>
  )
}

export function ChoiceCards<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
}: {
  name: string
  legend: string
  options: { value: T; title: string; text?: string }[]
  value: T | ''
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className={`flex cursor-pointer gap-3 rounded-2xl border-2 bg-card p-4 ${
            value === o.value ? 'border-brand' : 'border-line'
          }`}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="mt-1 size-5 shrink-0 accent-brand"
          />
          <span>
            <span className="block font-semibold">{o.title}</span>
            {o.text && <span className="block text-sm text-muted">{o.text}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** Mali izbor u jednom redu (npr. pol, iskustvo). */
export function Segmented<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string
  options: { value: T; label: string }[]
  value: T | ''
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="flex gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`min-h-12 flex-1 rounded-xl border-2 px-3 text-base font-medium ${
              value === o.value ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-card'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * Tabs or filters as chips. They wrap onto a second line on a narrow phone instead of scrolling
 * sideways, so no chip is ever cut off at the edge of the screen.
 */
const CHIP_GAP = 8
const CHIP_PADDING = 24

export function ChipTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  kind = 'tabs',
  inCard = false,
  byContent = false,
  className = '',
}: {
  label: string
  items: { value: T; label: ReactNode }[]
  value: T
  onChange: (value: T) => void
  /** Tabs switch what is shown below; filters (aria-pressed) narrow a list. */
  kind?: 'tabs' | 'filters'
  /** Inside a card the idle chips take the page colour so they still stand out. */
  inCard?: boolean
  /** Three uneven labels: each chip as wide as its text needs, so they share one row on a phone. */
  byContent?: boolean
  className?: string
}) {
  const tabs = kind === 'tabs'
  const box = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(items.length)
  // Equal columns that fill every row: never a sideways scroll, never a label broken in two,
  // never a lone chip on the last line.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const labels = [...el.querySelectorAll<HTMLElement>('[data-chip-label]')]
      const widest = Math.max(0, ...labels.map((l) => l.getBoundingClientRect().width)) + CHIP_PADDING
      setColumns(chipColumns(labels.length, Math.ceil(widest), el.clientWidth))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    // The box (screen width) and each label (a count that grows) can both change the columns.
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.querySelectorAll('[data-chip-label]').forEach((l) => observer.observe(l))
    return () => observer.disconnect()
  }, [items.length])
  const basis = `calc((100% - ${(columns - 1) * CHIP_GAP}px) / ${columns} - 0.5px)`
  return (
    <div ref={box} role={tabs ? 'tablist' : 'group'} aria-label={label} className={`flex flex-wrap gap-2 ${className}`}>
      {items.map((item) => {
        const active = item.value === value
        return (
          <button
            key={item.value}
            type="button"
            {...(tabs ? { role: 'tab', 'aria-selected': active } : { 'aria-pressed': active })}
            onClick={() => onChange(item.value)}
            style={{ flexBasis: byContent ? 'auto' : basis }}
            className={`flex min-h-10 min-w-0 grow items-center justify-center rounded-full px-3 text-sm font-semibold ring-1 ${
              active ? 'bg-brand text-white ring-brand' : `${inCard ? 'bg-surface' : 'bg-card'} text-ink ring-line active:bg-brand-soft`
            }`}
          >
            <span data-chip-label className="inline-flex items-center gap-1.5 whitespace-nowrap">{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Zaglavlje ekrana preko celog prikaza (bez donje navigacije): nazad, naslov, akcija. */
function HeaderActions({ action }: { action?: ReactNode }) {
  const account = useContext(HeaderAccount)
  if (!action && !account) return null
  return <div className="flex shrink-0 items-center gap-2 pt-1">{action}{account}</div>
}

export function ScreenHeader({ title, onBack, action }: { title: string; onBack: () => void; action?: ReactNode }) {
  const { t } = useTranslation()
  const account = useContext(HeaderAccount)
  return (
    <header className="pt-safe sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex min-h-14 max-w-xl items-center gap-2 pl-2 pr-3">
        <button type="button" onClick={onBack} aria-label={t('common.back')} className="flex size-11 items-center justify-center rounded-full active:bg-line">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1 className="flex-1 truncate text-lg font-semibold">{title}</h1>
        {action}
        {account}
      </div>
    </header>
  )
}

export const selectClass =
  'app-input min-h-12 w-full rounded-2xl border border-line bg-card px-4 text-base outline-none focus:border-brand'

export function SelectField({
  label,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = props.id ?? props.name
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select id={id} className={selectClass} {...props}>
        {children}
      </select>
    </div>
  )
}

/** Učitavanje preko celog ekrana; ne ulazi ispod statusne trake telefona. */
export function LoadingScreen() {
  const { t } = useTranslation()
  return (
    <div className="pt-safe">
      <p className="p-6 text-center text-muted">{t('common.loading')}</p>
    </div>
  )
}
