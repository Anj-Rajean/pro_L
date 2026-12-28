import { X } from 'lucide-react'
import type { Ref } from 'react'

import { cn } from '@/lib/cn'
import './CloseButton.css'

/** Pastille neutre de fermeture : le rouge reste réservé aux actions destructives. */
export function CloseDot() {
  return (
    <span
      aria-hidden="true"
      className="bg-secondary text-label group-hover:bg-secondary-hover flex size-7 items-center justify-center rounded-full transition-colors"
    >
      <X className="size-4" strokeWidth={2} />
    </span>
  )
}

/** La cible tactile reste de 44 px indépendamment de la taille de la croix. */
export function CloseButton({
  label,
  onClick,
  className,
  variant = 'dot',
  ref,
}: {
  label: string
  onClick: () => void
  className?: string
  variant?: 'dot' | 'glass'
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn('group flex size-11 items-center justify-center rounded-full', className)}
    >
      {variant === 'glass' ? (
        <span className="close-glass" aria-hidden="true">
          <X className="size-5" strokeWidth={1.8} />
        </span>
      ) : (
        <CloseDot />
      )}
    </button>
  )
}
