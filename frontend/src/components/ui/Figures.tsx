import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { cn } from '@/lib/cn'

export interface Figure {
  label: string
  value: ReactNode
  detail?: ReactNode
  to?: string
  danger?: boolean
}

/** Chiffres posés sur la page au-dessus d'un filet, sans carte. */
export function Figures({ label, items }: { label: string; items: Figure[] }) {
  return (
    <section
      aria-label={label}
      className="border-separator grid grid-cols-2 gap-x-8 gap-y-6 border-b pb-6 sm:flex sm:flex-wrap sm:gap-x-14"
    >
      {items.map(({ label: name, value, detail, to, danger }) => {
        const content = (
          <>
            <span className="text-footnote text-label-2 block wrap-anywhere">{name}</span>
            <span
              className={cn(
                'text-headline sm:text-title3 mt-1 block font-semibold tracking-tight wrap-anywhere tabular-nums',
                danger ? 'text-danger' : to && 'group-hover:text-accent transition-colors',
              )}
            >
              {value}
            </span>
            {detail ? <span className="text-footnote text-label-2 block">{detail}</span> : null}
          </>
        )
        return to ? (
          <Link key={name} to={to} className="group min-w-0">
            {content}
          </Link>
        ) : (
          <div key={name} className="min-w-0">
            {content}
          </div>
        )
      })}
    </section>
  )
}
