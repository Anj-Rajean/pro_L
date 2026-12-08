import type { CSSProperties } from 'react'

import { cn } from '@/lib/cn'

/** Rang d'un élément dans une apparition en cascade (classes `a-…`). */
export const order = (i: number) => ({ '--i': i }) as CSSProperties

const cta =
  'group text-body inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 font-semibold transition-[background-color,border-color,scale] duration-[180ms] active:scale-[0.98]'
export const ctaClass = {
  primary: cn(cta, 'bg-accent text-on-accent hover:bg-accent-hover'),
  secondary: cn(cta, 'border-separator-strong bg-surface text-label hover:border-label-3 border'),
  onGreen: cn(cta, 'bg-white text-[#075f55] hover:bg-[#e6f2f0]'),
  outlineOnGreen: cn(cta, 'border border-white/60 text-white hover:bg-white/10'),
}

/** Surface des aperçus de l'application. */
export const panelClass = 'border-separator bg-surface rounded-[1.5rem] border shadow-raised'
