import type { ReactNode } from 'react'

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
  options: { value: T; label: string; icon?: ReactNode }[]
  onChange: (value: T) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="border-separator bg-surface flex h-10 rounded-lg border p-0.5 max-md:h-11"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'text-footnote flex items-center gap-1.5 rounded-md px-3 font-semibold transition-colors',
            option.value === value ? 'bg-fill text-label' : 'text-label-2 hover:text-label',
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}
