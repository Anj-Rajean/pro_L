import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger'

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-fill text-label-2',
  accent: 'bg-accent-soft text-accent-hover',
  info: 'bg-info-soft text-info',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
}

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
        'text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold whitespace-nowrap',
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
