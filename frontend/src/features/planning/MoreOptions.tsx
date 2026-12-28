import { ChevronRight } from 'lucide-react'
import { useId, type ReactNode } from 'react'

import { cn } from '@/lib/cn'

/** Champs facultatifs repliés : ils restent montés, donc leurs valeurs sont conservées. */
export function MoreOptions({
  title = 'Plus d’options',
  open,
  onToggle,
  children,
}: {
  title?: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="border-separator border-t">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="text-body flex min-h-12 w-full items-center justify-between text-left"
      >
        {title}
        <ChevronRight
          aria-hidden="true"
          className={cn(
            'text-label-3 size-4 transition-transform motion-reduce:transition-none',
            open && 'rotate-90',
          )}
        />
      </button>
      <div id={id} hidden={!open} className="expand">
        <div className="py-2">{children}</div>
      </div>
    </div>
  )
}
