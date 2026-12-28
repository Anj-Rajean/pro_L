import { useId, type ReactNode } from 'react'

import { cn } from '@/lib/cn'

export interface FieldRenderProps {
  id: string
  'aria-invalid': boolean | undefined
  'aria-describedby': string | undefined
  'aria-required': boolean | undefined
}

export interface FieldProps {
  label: string
  error?: string | undefined
  hint?: ReactNode
  required?: boolean
  className?: string
  hideLabel?: boolean
  action?: ReactNode
  below?: ReactNode
  children: (props: FieldRenderProps) => ReactNode
}

/** Associe libellé, aide et erreur au contrôle (lecteurs d'écran compris). */
export function Field({
  label,
  error,
  hint,
  required,
  className,
  hideLabel,
  action,
  below,
  children,
}: FieldProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const belowId = below ? `${id}-below` : undefined
  const describedBy = [errorId, hintId, belowId].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {/* Libellé masqué : la ligne sort du flux, sinon le champ se décale de ses voisins. */}
      <div
        className={cn('flex min-w-0 items-center justify-between gap-2', hideLabel && !action && 'sr-only')}
      >
        <label
          htmlFor={id}
          className={cn(
            'text-footnote text-label-2 min-w-0 font-medium',
            required && "after:text-label-3 after:ml-0.5 after:content-['*']",
            hideLabel && 'sr-only',
          )}
        >
          {label}
        </label>
        {action ? <div className="-my-1 shrink-0">{action}</div> : null}
      </div>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
        'aria-required': required || undefined,
      })}
      {error ? (
        <p id={errorId} className="text-footnote text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {hint ? (
        <div id={hintId} className="text-footnote text-label-3">
          {hint}
        </div>
      ) : null}
      {below ? <div id={belowId}>{below}</div> : null}
    </div>
  )
}

export const controlClass = cn(
  'h-10 max-md:h-11 w-full rounded-control border border-control bg-surface px-3 text-body max-md:text-base text-label',
  'placeholder:text-label-3 transition-[border-color,box-shadow] duration-150',
  'hover:border-label-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft',
  'aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger-soft',
  'disabled:cursor-not-allowed disabled:bg-fill disabled:text-label-3',
)
