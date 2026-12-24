import type { ReactNode } from 'react'

import { useEnter } from '@/lib/motion'

import { Brand } from './Brand'
import { SlimFooter } from './Footer'
import { GlassHeader } from './GlassHeader'
import { PublicHeader } from './PublicHeader'

/** Écrans d’entrée. Le visuel reste en place pendant le défilement du formulaire. */
export function AccessLayout({
  title,
  subtitle,
  children,
  switchAccount,
  signup = false,
}: {
  title: string
  subtitle: string
  children: ReactNode
  switchAccount: ReactNode
  signup?: boolean
}) {
  const mainRef = useEnter<HTMLElement>()
  return (
    <div className="atelier-access bg-surface mx-auto min-h-dvh lg:grid lg:grid-cols-[46%_1fr]">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:p-2"
      >
        Aller au contenu
      </a>
      <aside className="sticky top-0 hidden h-dvh p-5 pr-0 lg:block" aria-hidden="true">
        <div className="relative flex h-full items-end overflow-hidden rounded-[1.75rem] bg-[#132f29]">
          <img src="/images/maison-moderne.webp" alt="" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-[#07241f]/85 via-transparent via-55% to-transparent" />
          <p className="relative p-[3.5vw] text-[clamp(2.25rem,3.6vw,4.5rem)] leading-[1.06] font-[550] tracking-[-.055em] text-white">
            Votre chantier,
            <br />
            étape par étape.
          </p>
        </div>
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-x-3 px-5 py-4 sm:px-10 lg:py-7">
          <Brand className="atelier-brand text-accent [&>svg:first-child]:h-6" />
          <div className="text-footnote text-label-2 flex items-center gap-1.5 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center">
            {switchAccount}
          </div>
        </header>
        <main
          ref={mainRef}
          id="contenu"
          className={`mx-auto my-auto w-full px-5 py-8 sm:px-10 ${signup ? 'max-w-[40rem]' : 'max-w-[31rem]'}`}
        >
          <h1 className="font-sans text-[clamp(2.15rem,3.4vw,3rem)] leading-[1.1] font-[590] tracking-[-.055em]">
            {title}
          </h1>
          <p className="text-label-2 mt-3 mb-8 text-base leading-relaxed">{subtitle}</p>
          {children}
        </main>
        <SlimFooter />
      </div>
    </div>
  )
}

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
