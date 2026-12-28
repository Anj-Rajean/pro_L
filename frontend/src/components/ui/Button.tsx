import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { cn } from '@/lib/cn'

import { Spinner } from './Spinner'

export type ButtonVariant =
  'emphasis' | 'primary' | 'secondary' | 'plain' | 'destructive' | 'destructive-plain'
export type ButtonSize = 'sm' | 'md' | 'lg'

/**
 * Une seule apparence pour l'action principale : `primary` et `emphasis` sont identiques.
 * Le vert reste réservé aux liens, aux boutons discrets (`plain`) et à la progression.
 */
const main = 'bg-emphasis text-on-emphasis hover:bg-emphasis-hover'

const variants: Record<ButtonVariant, string> = {
  emphasis: main,
  primary: main,
  secondary: 'bg-secondary text-label hover:bg-secondary-hover',
  plain: 'text-accent hover:bg-accent-soft hover:text-accent-hover',
  destructive: 'bg-danger text-on-danger hover:opacity-90',
  'destructive-plain': 'text-danger hover:bg-danger-soft',
}

/** Sous 768 px, toutes les tailles gardent une cible tactile d'au moins 44 px. */
const sizes: Record<ButtonSize, string> = {
  // La zone cliquable déborde de 4 px en haut et en bas : 40 px à viser pour 32 px visibles.
  sm: "relative after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] h-8 max-md:h-11 max-md:min-w-11 px-3 text-footnote gap-1.5",
  md: 'h-10 max-md:h-11 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-sm gap-2',
}

/** Choix à cocher en forme de bouton : niveau, mois… Même hauteur et même contour que les champs. */
export function choiceClass(selected: boolean, className?: string): string {
  return cn(
    'h-10 max-md:h-11 rounded-control border px-2 text-sm font-medium transition-colors duration-150',
    'disabled:cursor-not-allowed disabled:opacity-50',
    selected
      ? 'border-label bg-label text-background'
      : 'border-control bg-surface enabled:hover:border-label',
    className,
  )
}

export function buttonClass(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
): string {
  return cn(
    'inline-flex items-center justify-center rounded-lg font-semibold whitespace-nowrap select-none',
    'transition-[background-color,opacity] duration-150',
    'disabled:cursor-not-allowed disabled:opacity-50',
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
