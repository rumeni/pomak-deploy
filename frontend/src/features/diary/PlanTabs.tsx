/** Two or three choices in one row: whose plan, which week. */
export function PlanTabs<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="grid rounded-full bg-brand-soft p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={`min-h-11 rounded-full px-2 text-sm font-semibold ${o.value === value ? 'bg-accent text-white' : 'text-muted'}`}>{o.label}</button>
      ))}
    </div>
  )
}
