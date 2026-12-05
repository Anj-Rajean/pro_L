import { Eye, EyeOff } from 'lucide-react'
import { forwardRef, useState, type InputHTMLAttributes } from 'react'

import { cn } from '@/lib/cn'
import { passwordStrength } from '@/lib/validation'

import { Field, controlClass } from './Field'

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  error?: string | undefined
  hint?: React.ReactNode
  /** Affiche l'indicateur de robustesse (nouveau mot de passe). */
  showStrength?: boolean
  strengthValue?: string
}

const barTones = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success']

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  { label, error, hint, required, className, showStrength, strengthValue = '', ...rest },
  ref,
) {
  const [visible, setVisible] = useState(false)
  const strength = passwordStrength(strengthValue)
  return (
    <Field
      label={label}
      error={error}
      required={required}
      className={className}
      hint={
        showStrength ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex gap-1" aria-hidden="true">
              {[1, 2, 3, 4].map((step) => (
                <span
                  key={step}
                  className={cn(
                    'bg-fill h-1 flex-1 rounded-full transition-colors duration-200',
                    strength.level >= step && barTones[strength.level],
                  )}
                />
              ))}
            </div>
            <span aria-live="polite">
              {strength.label ? `Robustesse : ${strength.label}. ` : ''}
              {hint}
            </span>
          </div>
        ) : (
          hint
        )
      }
    >
      {(field) => (
        <div className="relative">
          <input
            ref={ref}
            type={visible ? 'text' : 'password'}
            className={cn(controlClass, 'pr-12')}
            required={required}
            spellCheck={false}
            autoCapitalize="none"
            {...field}
            {...rest}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="rounded-r-control text-label-3 hover:text-label absolute inset-y-0 right-0 flex w-11 items-center justify-center"
            aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            aria-pressed={visible}
          >
            {visible ? (
              <EyeOff className="size-4.5" aria-hidden="true" />
            ) : (
              <Eye className="size-4.5" aria-hidden="true" />
            )}
          </button>
        </div>
      )}
    </Field>
  )
})
