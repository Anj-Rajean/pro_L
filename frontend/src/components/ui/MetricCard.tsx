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
  const className =
    'rounded-card border-separator bg-surface shadow-card flex min-w-0 flex-col gap-2 border p-4 sm:p-5'
  const content = (
    <>
      <span className="text-footnote text-label-2 flex items-center justify-between gap-2">
        {label}
        {icon ? (
          <span className="bg-accent-soft text-accent flex size-8 items-center justify-center rounded-full">
            {icon}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          'text-title3 sm:text-title2 font-semibold tracking-tight break-words tabular-nums',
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

export function MetricGrid({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="atelier-metrics grid grid-cols-2 gap-3 lg:grid-cols-4">
      {children}
    </section>
  )
}
