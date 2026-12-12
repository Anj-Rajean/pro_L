import { AlertTriangle, Inbox } from 'lucide-react'
import type { ReactNode } from 'react'

import { errorMessage } from '@/lib/forms'

import { Button } from './Button'

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string
  description?: string
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="bg-accent-soft text-accent rounded-card mb-4 p-3">
        {icon ?? <Inbox className="size-6" aria-hidden="true" />}
      </div>
      <p className="text-headline font-semibold">{title}</p>
      {description ? <p className="text-body text-label-2 mt-1 max-w-sm">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function ErrorState({
  error,
  onRetry,
  title = 'Impossible de charger ces informations',
}: {
  error: unknown
  onRetry?: () => void
  title?: string
}) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <div className="bg-danger-soft text-danger mb-3 rounded-full p-3">
        <AlertTriangle className="size-6" aria-hidden="true" />
      </div>
      <p className="text-headline font-semibold">{title}</p>
      <p className="text-body text-label-2 mt-1 max-w-sm">{errorMessage(error)}</p>
      {onRetry ? (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          Réessayer
        </Button>
      ) : null}
    </div>
  )
}

export function Alert({
  tone = 'danger',
  children,
  title,
}: {
  tone?: 'danger' | 'success' | 'warning' | 'info'
  children: ReactNode
  title?: string
}) {
  const tones = {
    danger: 'bg-danger-soft text-danger',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    info: 'bg-accent-soft text-accent-hover',
  }
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-control text-body px-4 py-3 ${tones[tone]}`}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? 'text-label-2 mt-0.5' : ''}>{children}</div>
    </div>
  )
}
