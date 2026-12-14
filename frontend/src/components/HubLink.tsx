import { Link } from 'react-router-dom'

/** One field of a section's main screen (Training, Nutrition): what it is and how it stands now. */
export function HubLink({ to, icon, title, text, accent = false }: { to: string; icon: string; title: string; text: string; accent?: boolean }) {
  return (
    <Link to={to} className="app-card flex items-center gap-4 !p-4 active:bg-brand-soft">
      <svg viewBox="0 0 24 24" aria-hidden className={`size-7 shrink-0 ${accent ? 'text-accent' : 'text-ink'}`} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold tracking-tight">{title}</span>
        <span className="block text-sm text-muted">{text}</span>
      </span>
      <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
    </Link>
  )
}
