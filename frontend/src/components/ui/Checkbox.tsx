import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react'

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode
  error?: string | undefined
  description?: ReactNode
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, error, description, id, ...rest },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? autoId
  const errorId = error ? `${inputId}-error` : undefined
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-3">
        <input
          ref={ref}
          id={inputId}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          className="mt-0.5 size-5 shrink-0 cursor-pointer rounded-md accent-[var(--c-accent)]"
          {...rest}
        />
        <label htmlFor={inputId} className="text-body text-label cursor-pointer">
          {label}
          {description ? (
            <span className="text-footnote text-label-3 mt-0.5 block">{description}</span>
          ) : null}
        </label>
      </div>
      {error ? (
        <p id={errorId} className="text-footnote text-danger pl-8" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
})
