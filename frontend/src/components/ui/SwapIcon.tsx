import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

/** Deux icônes au même endroit : l'une se floute pendant que l'autre se précise. */
export function SwapIcon({ on, from, to }: { on: boolean; from: ReactNode; to: ReactNode }) {
  const layer =
    'col-start-1 row-start-1 grid place-items-center transition-[opacity,filter,scale] duration-200'
  const hidden = 'scale-75 opacity-0 blur-[3px]'
  return (
    <span aria-hidden="true" className="grid place-items-center">
      <span className={cn(layer, on && hidden)}>{from}</span>
      <span className={cn(layer, !on && hidden)}>{to}</span>
    </span>
  )
}
