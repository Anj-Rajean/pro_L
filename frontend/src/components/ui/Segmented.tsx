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
    <div role="group" aria-label={label} className="bg-fill flex rounded-full p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'text-footnote flex min-h-8 items-center gap-1.5 rounded-full px-3.5 font-semibold max-md:min-h-10',
            option.value === value ? 'bg-surface text-label shadow-sm' : 'text-label-2 hover:text-label',
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}
