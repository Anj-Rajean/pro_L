import { X } from 'lucide-react'
import type { Ref } from 'react'

import { cn } from '@/lib/cn'

/** Pastille rouge de fermeture des fenêtres macOS (croix toujours visible : pas de survol au doigt). */
export function CloseDot() {
  return (
    <span
      aria-hidden="true"
      className="flex size-4 items-center justify-center rounded-full border border-[#d9382f] bg-[#ff5f57] text-[#5c0700] transition-[filter] group-hover:brightness-90 group-active:brightness-75"
    >
      <X className="size-2.5" strokeWidth={3.5} />
    </span>
  )
}

/** Bouton rouge « fermer », en haut à gauche comme sur macOS. La zone cliquable dépasse la pastille. */
export function CloseButton({
  label,
  onClick,
  className,
  ref,
}: {
  label: string
  onClick: () => void
  className?: string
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
      <CloseDot />
    </button>
  )
}
