import { useId } from 'react'

import { cn } from '@/lib/cn'

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  description?: string
  disabled?: boolean
}

export function Switch({ checked, onChange, label, description, disabled }: SwitchProps) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <span id={`${id}-label`} className="text-body text-label block">
          {label}
        </span>
        {description ? (
          <span id={`${id}-desc`} className="text-footnote text-label-3 block">
            {description}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-7.5 w-12.5 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[""]',
          checked ? 'bg-accent' : 'bg-fill-strong',
          'disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'shadow-raised inline-block size-6.5 rounded-full transition-[transform,background-color] duration-200',
            checked ? 'bg-on-accent translate-x-5.5' : 'translate-x-0.5 bg-white',
          )}
        />
      </button>
    </div>
  )
}
