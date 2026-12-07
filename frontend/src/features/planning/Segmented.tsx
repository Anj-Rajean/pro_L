import { cn } from '@/lib/cn'

/** Choix exclusif court, en boutons accolés. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="bg-fill flex rounded-full p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'text-footnote min-h-8 rounded-full px-3.5 font-semibold max-md:min-h-10',
            option.value === value ? 'bg-accent text-on-accent' : 'text-label-2 hover:text-label',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
