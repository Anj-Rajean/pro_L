import { forwardRef, useState, type ChangeEvent } from 'react'

import { cn } from '@/lib/cn'

import { Field } from './Field'

export interface OTPInputProps {
  label?: string
  value: string
  onChange: (value: string) => void
  onComplete?: (value: string) => void
  error?: string | undefined
  disabled?: boolean
  focusOnMount?: boolean
  length?: number
  name?: string
}

/**
 * Saisie d'un code à 6 chiffres. Un seul champ réel (compatible collage, remplissage
 * automatique `one-time-code` et gestionnaires de mots de passe) affiché sous forme de cases.
 */
export const OTPInput = forwardRef<HTMLInputElement, OTPInputProps>(function OTPInput(
  {
    label = 'Code à 6 chiffres',
    value,
    onChange,
    onComplete,
    error,
    disabled,
    focusOnMount,
    length = 6,
    name = 'code',
  },
  ref,
) {
  const [focused, setFocused] = useState(false)
  const handle = (event: ChangeEvent<HTMLInputElement>) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, length)
    onChange(digits)
    if (digits.length === length) onComplete?.(digits)
  }
  return (
    <Field label={label} error={error}>
      {(field) => (
        <div className="relative mx-auto w-full max-w-xs">
          <input
            ref={ref}
            {...field}
            name={name}
            value={value}
            onChange={handle}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d*"
            disabled={disabled}
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={focusOnMount}
            className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
          />
          <div className="grid grid-cols-6 gap-2" aria-hidden="true">
            {Array.from({ length }, (_, index) => {
              const char = value[index] ?? ''
              const active =
                focused && (index === value.length || (index === length - 1 && value.length === length))
              return (
                <span
                  key={index}
                  className={cn(
                    'rounded-control bg-surface text-title2 flex h-13 items-center justify-center border font-mono font-semibold tabular-nums',
                    'transition-[border-color,box-shadow] duration-150',
                    error ? 'border-danger' : 'border-separator',
                    active && 'border-accent ring-accent-soft ring-4',
                    disabled && 'opacity-50',
                  )}
                >
                  {char}
                </span>
              )
            })}
          </div>
        </div>
      )}
    </Field>
  )
})
