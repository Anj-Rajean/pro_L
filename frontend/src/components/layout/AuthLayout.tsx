import type { ReactNode } from 'react'

import { Brand } from './Brand'

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  icon,
}: {
  title: string
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-10 sm:justify-center sm:py-16">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:p-2"
      >
        Aller au contenu
      </a>
      <div className="mb-8">
        <Brand />
      </div>
      <main id="contenu" className="w-full max-w-md">
        <div className="rounded-sheet border-separator bg-surface shadow-raised border px-6 py-8 sm:px-10 sm:py-10">
          {icon ? <div className="mb-4 flex justify-center">{icon}</div> : null}
          <h1 className="text-title2 text-center font-bold tracking-tight">{title}</h1>
          {subtitle ? <p className="text-body text-label-2 mt-2 text-center">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
        </div>
        {footer ? <div className="text-body text-label-2 mt-6 text-center">{footer}</div> : null}
      </main>
    </div>
  )
}

export function StatusIcon({
  children,
  tone = 'accent',
}: {
  children: ReactNode
  tone?: 'accent' | 'danger' | 'success' | 'warning'
}) {
  const tones = {
    accent: 'bg-accent-soft text-accent',
    danger: 'bg-danger-soft text-danger',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
  }
  return (
    <div className={`flex size-14 items-center justify-center rounded-full ${tones[tone]}`}>{children}</div>
  )
}
