import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

export function PlanningFields({
  title,
  children,
  variant = 'card',
}: {
  title: string
  children: ReactNode
  variant?: 'card' | 'plain'
}) {
  return (
    <fieldset className="min-w-0">
      <legend
        className={cn(
          'font-semibold tracking-tight',
          variant === 'plain' ? 'text-headline mb-3' : 'text-body mb-2',
        )}
      >
        {title}
      </legend>
      <div
        className={cn(
          'grid min-w-0 gap-4',
          variant === 'card' && 'bg-surface-2 rounded-2xl p-4',
        )}
      >
        {children}
      </div>
    </fieldset>
  )
}
