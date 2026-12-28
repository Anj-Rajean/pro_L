import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { cn } from '@/lib/cn'

import { cardHover } from './card'

/** Chiffre clé ; avec `to`, la carte conduit à la liste correspondante. */
export function MetricCard({
  label,
  value,
  detail,
  icon,
  to,
  danger,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: ReactNode
  to?: string
  danger?: boolean
}) {
  const className = 'rounded-card border-separator bg-surface flex min-w-0 flex-col gap-2 border p-4 sm:p-5'
  const content = (
    <>
      <span className="text-footnote text-label-2 flex items-center justify-between gap-2">
        {label}
        {icon ? <span className="text-label-2">{icon}</span> : null}
      </span>
      <span
        className={cn(
          'text-title3 sm:text-stat font-bold tracking-tight break-words tabular-nums',
          danger && 'text-danger',
        )}
      >
        {value}
      </span>
      {detail ? <span className="text-footnote text-label-2">{detail}</span> : null}
    </>
  )
  return to ? (
    <Link to={to} className={cn(className, cardHover)}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  )
}

/** `wide` : une colonne sur mobile, pour des montants qui ne tiennent pas sur une demi-largeur. */
export function MetricGrid({
  children,
  label,
  wide,
}: {
  children: ReactNode
  label: string
  wide?: boolean
}) {
  return (
    <section
      aria-label={label}
      className={cn('atelier-metrics grid gap-3 lg:grid-cols-4', wide ? 'sm:grid-cols-2' : 'grid-cols-2')}
    >
      {children}
    </section>
  )
}
