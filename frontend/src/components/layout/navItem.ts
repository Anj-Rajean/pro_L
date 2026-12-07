import { cn } from '@/lib/cn'

/** Entrée de la capsule : même aspect pour un lien ou un bouton. */
export const navItemClass = (active: boolean) =>
  cn(
    'text-footnote relative flex min-h-9 items-center gap-1 rounded-full px-3.5 font-medium whitespace-nowrap transition-colors',
    active ? 'text-label' : 'text-label-2 hover:text-label',
  )
