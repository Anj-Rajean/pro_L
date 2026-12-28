import { useEffect, useId, useRef, type ReactNode } from 'react'

import { cn } from '@/lib/cn'

import { CloseButton } from './CloseButton'

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  className?: string
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'side'
  /** Empêche la fermeture par Échap ou clic extérieur (ex. affichage unique de codes). */
  dismissible?: boolean
  /** Sans en-tête ni marges : le titre reste lu par les lecteurs d'écran, le contenu fournit la fermeture. */
  bare?: boolean
}

/**
 * Boîte de dialogue modale basée sur <dialog> : piège du focus, Échap, inertie du reste
 * de la page et restauration du focus sont gérés nativement par le navigateur.
 */
export function Dialog({
  open,
  onClose,
  title,
  className,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  bare = false,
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
        'rounded-sheet bg-surface text-label shadow-overlay m-auto w-[calc(100%-2rem)] p-0 backdrop:bg-black/25',
        'open:animate-sheet-in backdrop:animate-fade-in',
        {
          sm: 'max-w-sm',
          md: 'max-w-lg',
          lg: 'max-w-2xl',
          xl: 'max-w-6xl',
          side: 'md:rounded-sheet m-0 ml-auto h-dvh max-h-dvh w-full max-w-full rounded-none md:m-3 md:ml-auto md:h-[calc(100dvh-1.5rem)] md:max-h-[calc(100dvh-1.5rem)] md:w-[44vw] md:min-w-[30rem]',
        }[size],
        className,
      )}
    >
      {open ? (
        <div className={cn('flex max-h-[85dvh] flex-col', size === 'side' && 'h-full max-h-full')}>
          {dismissible && !bare ? (
            <CloseButton
              label="Fermer la fenêtre"
              onClick={onClose}
              variant="glass"
              className="absolute top-3 right-4 z-10"
            />
          ) : null}
          <header className={bare ? 'sr-only' : cn('px-6', dismissible ? 'pt-5 pr-[4.25rem]' : 'pt-6')}>
            <h2 id={titleId} className="text-title3 font-semibold tracking-tight">
              {title}
            </h2>
            {description ? (
              <div id={descId} className="text-body text-label-2 mt-1">
                {description}
              </div>
            ) : null}
          </header>
          {children ? (
            <div className={bare ? 'flex min-h-0 flex-col' : 'overflow-y-auto px-6 pt-4 pb-2'}>
              {children}
            </div>
          ) : null}
          {footer ? (
            <footer className="border-separator flex flex-wrap justify-end gap-2 border-t px-6 py-4">
              {footer}
            </footer>
          ) : bare ? null : (
            <div className="pb-4" />
          )}
        </div>
      ) : null}
    </dialog>
  )
}
