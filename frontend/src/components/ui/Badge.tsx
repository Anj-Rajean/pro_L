import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger'

const tones: Record<BadgeTone, string> = {
  neutral: 'text-label-2',
  accent: 'text-accent-hover',
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
}

/** État en toutes lettres : la couleur l'accompagne, sans fond ni contour. */
export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'text-caption inline-flex items-center gap-1 font-semibold whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

const STATUS_TONES: Record<string, BadgeTone> = {
  active: 'success',
  pending_verification: 'warning',
  suspended: 'danger',
  deactivated: 'neutral',
}

export function statusTone(status: string): BadgeTone {
  return STATUS_TONES[status] ?? 'neutral'
}
