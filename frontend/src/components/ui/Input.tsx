import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'

import { cn } from '@/lib/cn'

import { Field, controlClass } from './Field'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string | undefined
  hint?: React.ReactNode
  hideLabel?: boolean
  action?: ReactNode
  below?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, required, className, hideLabel, action, below, ...rest },
  ref,
) {
  return (
    <Field
      label={label}
      error={error}
      hint={hint}
      required={required}
      hideLabel={hideLabel}
      action={action}
      below={below}
      className={className}
    >
      {(field) => <input ref={ref} className={controlClass} required={required} {...field} {...rest} />}
    </Field>
  )
})

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
  error?: string | undefined
  hint?: React.ReactNode
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, required, className, rows = 4, ...rest },
  ref,
) {
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      {(field) => (
        <textarea
          ref={ref}
          rows={rows}
          className={cn(controlClass, 'h-auto min-h-24 py-2.5 leading-relaxed')}
          required={required}
          {...field}
          {...rest}
        />
      )}
    </Field>
  )
})
