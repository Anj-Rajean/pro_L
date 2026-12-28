import { Link } from 'react-router'

import { cn } from '@/lib/cn'
import { useThemePreference } from '@/lib/theme'

const assets = {
  logo: ['logo-clair', 'logo-sombre'],
  icon: ['icone-clair', 'icone-sombre'],
  intro: ['IOLTY-Mouvement-Intro-Clair', 'IOLTY-Mouvement-Intro-Sombre'],
  loading: ['IOLTY-Mouvement-Chargement-Clair', 'IOLTY-Mouvement-Chargement-Sombre'],
} as const

export function BrandMark({
  variant = 'icon',
  className = 'size-8',
}: {
  variant?: keyof typeof assets
  className?: string
}) {
  const theme = useThemePreference()
  const [light, dark] = assets[variant]
  return (
    <picture className={cn('block', className)}>
      {theme === 'system' && <source media="(prefers-color-scheme: dark)" srcSet={`/brand/${dark}.svg`} />}
      <img
        className="size-full object-contain"
        alt=""
        src={`/brand/${theme === 'dark' ? dark : light}.svg`}
      />
    </picture>
  )
}

export function Brand({
  to = '/',
  className,
  compact,
  intro,
  small,
}: {
  to?: string
  className?: string
  compact?: boolean
  intro?: boolean
  /** Logo avec texte réduit, pour les menus. */
  small?: boolean
}) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex h-11 items-center justify-center gap-2 rounded-lg',
        compact && 'w-11',
        className,
      )}
      aria-label={compact ? 'IOLTY — accueil' : 'IOLTY Madagascar — accueil'}
    >
      <BrandMark
        variant={compact ? 'icon' : intro ? 'intro' : 'logo'}
        className={compact ? 'size-7' : small ? 'h-5 w-16' : 'h-11 w-24 sm:w-28'}
      />
      {!compact && (
        <span className={cn('text-label-2 font-medium', small ? 'text-footnote' : 'text-body')}>
          Madagascar
        </span>
      )}
    </Link>
  )
}
