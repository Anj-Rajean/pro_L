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
  const className = 'rounded-card border-separator bg-surface shadow-card flex flex-col gap-1 border p-4'
  const content = (
    <>
      <span className="text-footnote text-label-2 flex items-center justify-between gap-2">
        {label}
        {icon ? <span className="text-accent">{icon}</span> : null}
      </span>
      <span className={cn('text-title3 font-semibold tabular-nums', danger && 'text-danger')}>{value}</span>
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

export function MetricGrid({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {children}
    </section>
  )
}
