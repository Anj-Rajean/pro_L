import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { cn } from '@/lib/cn'

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  /** Empêche la fermeture par Échap ou clic extérieur (ex. affichage unique de codes). */
  dismissible?: boolean
}

/**
 * Boîte de dialogue modale basée sur <dialog> : piège du focus, Échap, inertie du reste
 * de la page et restauration du focus sont gérés nativement par le navigateur.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    // Le clic sur le fond n'est qu'un confort souris : Échap est géré nativement (onCancel).
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => {
        event.preventDefault()
        if (dismissible) onClose()
      }}
      onClick={(event) => {
        if (dismissible && event.target === ref.current) onClose()
      }}
      className={cn(
        'rounded-sheet bg-surface text-label shadow-overlay m-auto w-[calc(100%-2rem)] p-0 backdrop:bg-black/40',
        'open:animate-sheet-in backdrop:animate-fade-in',
        { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' }[size],
      )}
    >
      {open ? (
        <div className="flex max-h-[85dvh] flex-col">
          <header className="flex items-start justify-between gap-4 px-6 pt-6">
            <div>
              <h2 id={titleId} className="text-title3 font-semibold">
                {title}
              </h2>
              {description ? (
                <div id={descId} className="text-body text-label-2 mt-1">
                  {description}
                </div>
              ) : null}
            </div>
            {dismissible ? (
              <button
                type="button"
                onClick={onClose}
                className="text-label-3 hover:bg-fill hover:text-label -mt-1 -mr-2 rounded-full p-2"
                aria-label="Fermer la fenêtre"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            ) : null}
          </header>
          {children ? <div className="overflow-y-auto px-6 pt-4 pb-2">{children}</div> : null}
          {footer ? (
            <footer className="flex flex-wrap justify-end gap-2 px-6 pt-4 pb-6">{footer}</footer>
          ) : (
            <div className="pb-4" />
          )}
        </div>
      ) : null}
    </dialog>
  )
}
