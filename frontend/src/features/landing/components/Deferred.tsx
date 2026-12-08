import { Suspense, type ReactNode } from 'react'

import { Skeleton } from '@/components/ui/Skeleton'

import { useInView } from '../hooks/useInView'

/** Charge une démonstration à l'approche de l'écran ; sa place est réservée. */
export function Deferred({ className, children }: { className: string; children: ReactNode }) {
  const [ref, near] = useInView<HTMLDivElement>('800px 0px')
  const placeholder = <Skeleton className="h-96 w-full rounded-3xl" />
  return (
    <div ref={ref} className={className}>
      {near ? <Suspense fallback={placeholder}>{children}</Suspense> : placeholder}
    </div>
  )
}
