import type { CSSProperties } from 'react'

import { cn } from '@/lib/cn'

/** Rang d'un élément dans une apparition en cascade (classes `a-…`). */
export const order = (i: number) => ({ '--i': i }) as CSSProperties

const cta =
  'group text-sm inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-6 font-semibold transition-colors duration-[180ms]'
export const ctaClass = {
  primary: cn(cta, 'bg-emphasis text-on-emphasis hover:bg-emphasis-hover'),
  secondary: cn(cta, 'bg-secondary text-label hover:bg-secondary-hover'),
  onNight: cn(cta, 'text-night bg-white hover:bg-white/85'),
  outlineOnNight: cn(cta, 'border border-white/60 text-white hover:bg-white/10'),
}

/** Surface des aperçus de l'application. */
export const panelClass = 'border-separator bg-surface rounded-card border'
