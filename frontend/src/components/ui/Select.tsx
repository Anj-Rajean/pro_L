import { ChevronDown } from 'lucide-react'
import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react'

import { cn } from '@/lib/cn'

import { Field, controlClass } from './Field'

export interface SelectOption {
  value: string
  label: string
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  options: readonly SelectOption[]
  error?: string | undefined
  hint?: React.ReactNode
  placeholder?: string
  hideLabel?: boolean
  action?: ReactNode
  below?: ReactNode
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, options, error, hint, placeholder, required, className, hideLabel, action, below, ...rest },
  ref,
) {
  return (
    <Field
      label={label}
      error={error}
      hint={hint}
      required={required}
      className={className}
      hideLabel={hideLabel}
      action={action}
      below={below}
    >
      {(field) => (
        <div className="relative">
          <select
            ref={ref}
            className={cn(controlClass, 'appearance-none pr-10')}
            required={required}
            {...field}
            {...rest}
          >
            {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="text-label-3 pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
      )}
    </Field>
  )
})
