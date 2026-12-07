import type { ReactNode } from 'react'

import { useEnter } from '@/lib/motion'

import { Brand } from './Brand'
import { SlimFooter } from './Footer'
import { GlassHeader } from './GlassHeader'
import { PublicHeader } from './PublicHeader'

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  icon,
  bare,
}: {
  title: string
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  icon?: ReactNode
  /** Page d'erreur, affichée hors de la session : la capsule ne contient que le logo. */
  bare?: boolean
}) {
  const mainRef = useEnter<HTMLElement>()
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex flex-1 flex-col items-center px-4 pt-24 pb-10 sm:justify-center sm:pt-28 sm:pb-16">
        <a
          href="#contenu"
          className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:p-2"
        >
          Aller au contenu
        </a>
        {bare ? (
          <GlassHeader>
            <Brand className="shrink-0" compact />
          </GlassHeader>
        ) : (
          <PublicHeader />
        )}
        <main ref={mainRef} id="contenu" className="w-full max-w-md">
          <div className="rounded-sheet border-separator bg-surface shadow-raised border px-6 py-8 sm:px-10 sm:py-10">
            {icon ? <div className="mb-4 flex justify-center">{icon}</div> : null}
            <h1 className="text-title3 text-center font-bold">{title}</h1>
            {subtitle ? <p className="text-body text-label-2 mt-2 text-center">{subtitle}</p> : null}
            <div className="mt-8">{children}</div>
          </div>
          {footer ? <div className="text-body text-label-2 mt-6 text-center">{footer}</div> : null}
        </main>
      </div>
      <SlimFooter />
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
    accent: 'bg-accent-soft text-accent-hover',
    danger: 'bg-danger-soft text-danger',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
  }
  return (
    <div className={`flex size-14 items-center justify-center rounded-full ${tones[tone]}`}>{children}</div>
  )
}
