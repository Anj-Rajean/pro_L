import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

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
    <div className="bg-surface min-h-dvh lg:grid lg:grid-cols-[44%_1fr]">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:p-2"
      >
        Aller au contenu
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between overflow-hidden bg-[#082e2a] p-[4vw] text-white lg:flex">
        <img src="/images/maison-moderne.webp" alt="" className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0 bg-linear-to-b from-[#06231f]/70 via-[#06231f]/5 via-35% to-[#021e1c]/95" />
        <Brand className="relative self-start text-white [&>svg:first-child]:h-6 [&>svg:last-child]:h-4" />
        <div className="relative max-w-lg">
          <div className="mb-5 flex items-center gap-3 text-xs font-semibold tracking-[.18em] uppercase">
            <span className="h-0.5 w-9 bg-teal-300" />
            Construction à Madagascar
          </div>
          <p className="font-display text-[clamp(2.5rem,4vw,4.75rem)] leading-[1.05] font-semibold tracking-[-.04em]">
            Votre chantier,
            <br />
            étape par étape.
          </p>
          <p className="mt-5 max-w-sm text-base leading-relaxed text-white/90">
            Du premier devis à la remise des clés, clients et ingénieurs suivent ensemble chaque projet sur
            IOLTY.
          </p>
        </div>
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="text-footnote text-label-2 flex flex-wrap items-center justify-between gap-x-3 px-5 py-3 sm:px-10 lg:py-5">
          <Brand className="lg:hidden" />
          <Link to="/" className="hover:text-accent hidden items-center gap-2 lg:inline-flex">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Retour à l’accueil
          </Link>
          <div>{switchAccount}</div>
        </header>
        <main
          ref={mainRef}
          id="contenu"
          className={`mx-auto my-auto w-full px-5 py-7 sm:px-10 ${signup ? 'max-w-[40rem]' : 'max-w-[32rem]'}`}
        >
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="text-label-2 mt-2 mb-6 text-sm leading-relaxed">{subtitle}</p>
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
