import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { cn } from '@/lib/cn'

/** Groupe de réglages façon « Réglages » : titre, liste arrondie, note de bas. */
export function SettingsSection({
  title,
  description,
  footer,
  children,
  className,
  padded = false,
  flat = false,
}: {
  title?: string
  description?: string
  footer?: ReactNode
  children: ReactNode
  className?: string
  /** Contenu libre (formulaire, liste) plutôt que des lignes de réglages : ajoute une marge intérieure. */
  padded?: boolean
  /** Sans carte : un titre, un filet, le contenu (pages du projet). */
  flat?: boolean
}) {
  if (flat)
    return (
      <section className={cn('min-w-0', className)}>
        {title ? (
          <h2 className="text-headline lg:text-title3 font-semibold tracking-tight">{title}</h2>
        ) : null}
        {description ? <p className="text-footnote text-label-2 mt-1 max-w-prose">{description}</p> : null}
        <div className={cn('border-separator mt-3 border-t', padded && 'pt-5')}>{children}</div>
        {footer ? <div className="text-footnote text-label-2 mt-3">{footer}</div> : null}
      </section>
    )
  return (
    <section className={cn('flex flex-col gap-2', className)}>
      {title ? (
        <div className="px-1">
          <h2 className="text-headline lg:text-title3 font-semibold tracking-tight">{title}</h2>
          {description ? <p className="text-footnote text-label-3">{description}</p> : null}
        </div>
      ) : null}
      <div
        className={cn(
          'rounded-card border-separator bg-surface overflow-hidden border',
          padded && 'p-4 sm:p-5',
        )}
      >
        {children}
      </div>
      {footer ? <div className="text-footnote text-label-3 px-1">{footer}</div> : null}
    </section>
  )
}

export function SettingsRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('border-separator border-b px-4 py-3.5 last:border-0 sm:px-5', className)}>
      {children}
    </div>
  )
}

export function SettingsLink({
  to,
  icon,
  label,
  value,
}: {
  to: string
  icon?: ReactNode
  label: string
  value?: ReactNode
}) {
  return (
    <Link
      to={to}
      className="border-separator hover:bg-fill/60 flex items-center gap-3 border-b px-4 py-3.5 transition-colors last:border-0 sm:px-5"
    >
      {icon ? <span className="text-label-2">{icon}</span> : null}
      <span className="text-body flex-1">{label}</span>
      {value ? <span className="text-body text-label-3">{value}</span> : null}
      <ChevronRight className="text-label-3 size-4" aria-hidden="true" />
    </Link>
  )
}

export function SecurityCard({
  icon,
  title,
  status,
  tone = 'neutral',
  description,
  action,
}: {
  icon: ReactNode
  title: string
  status: string
  tone?: 'success' | 'warning' | 'neutral'
  description: string
  action?: ReactNode
}) {
  const tones = {
    success: 'text-success',
    warning: 'text-warning',
    neutral: 'text-label-2',
  }
  return (
    <div className="rounded-card border-separator bg-surface flex flex-col gap-4 border p-5 sm:flex-row sm:items-center">
      <div className={cn('shrink-0', tones[tone])}>{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-headline font-semibold">{title}</h2>
          <span className={cn('text-caption font-semibold whitespace-nowrap', tones[tone])}>{status}</span>
        </div>
        <p className="text-body text-label-2 mt-0.5">{description}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-card border-separator bg-surface border p-4 sm:p-6', className)}>
      {children}
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  /** Référence courte (DEM-00001) affichée au-dessus du titre. */
  eyebrow?: string
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-footnote text-accent mb-1 font-semibold tabular-nums">{eyebrow}</p>
        ) : null}
        <h1 className="text-title3 sm:text-title2 lg:text-title1 font-bold tracking-tight">{title}</h1>
        {description ? <div className="text-body text-label-2 mt-2 max-w-prose">{description}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  )
}
