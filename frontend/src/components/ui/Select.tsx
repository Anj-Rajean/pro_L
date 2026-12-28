import { ChevronDown } from 'lucide-react'
import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react'

import { cn } from '@/lib/cn'

import { Field, controlClass } from './Field'

/** Liste native et son chevron, identiques partout. `className` règle la largeur. */
export const SelectControl = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }
>(function SelectControl({ className, children, ...rest }, ref) {
  return (
    <div className={cn('relative', className)}>
      <select ref={ref} className={cn(controlClass, 'appearance-none truncate pr-9')} {...rest}>
        {children}
      </select>
      <ChevronDown
        className="text-label-3 pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2"
        aria-hidden="true"
      />
    </div>
  )
})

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
        <SelectControl ref={ref} required={required} {...field} {...rest}>
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectControl>
      )}
    </Field>
  )
})
