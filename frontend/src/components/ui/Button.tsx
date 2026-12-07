import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { cn } from '@/lib/cn'

import { Spinner } from './Spinner'

export type ButtonVariant = 'primary' | 'secondary' | 'plain' | 'destructive' | 'destructive-plain'
export type ButtonSize = 'sm' | 'md' | 'lg'

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover shadow-card',
  secondary: 'bg-fill text-label hover:bg-fill-strong',
  plain: 'text-accent hover:bg-accent-soft hover:text-accent-hover',
  destructive: 'bg-danger text-on-danger hover:opacity-90 shadow-card',
  'destructive-plain': 'text-danger hover:bg-danger-soft',
}

/** Sous 768 px, toutes les tailles gardent une cible tactile d'au moins 44 px. */
const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 max-md:h-11 max-md:min-w-11 px-3 text-footnote gap-1.5',
  md: 'h-10 max-md:h-11 px-4 text-body gap-2',
  lg: 'h-12 px-5 text-headline gap-2',
}

export function buttonClass(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
): string {
  return cn(
    'inline-flex items-center justify-center rounded-control font-semibold whitespace-nowrap select-none',
    'transition-[background-color,opacity,transform] duration-150 active:scale-[0.98]',
    'disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
    variants[variant],
    sizes[size],
    className,
  )
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
  fullWidth?: boolean
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  fullWidth,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, cn(fullWidth && 'w-full', className))}
      disabled={disabled ?? loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner label="Traitement en cours" /> : icon}
      {children}
    </button>
  )
}
