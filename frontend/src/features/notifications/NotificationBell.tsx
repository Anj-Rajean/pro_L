import { Bell } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { Button } from '@/components/ui/Button'
import { errorMessage } from '@/lib/forms'
import { useToast } from '@/components/ui/Toast'

import { NotificationItem } from './NotificationItem'
import { useMarkRead, useNotificationPolling, useNotifications } from './queries'

const PREVIEW = 6

/** Cloche de la barre supérieure : nombre de notifications non lues et aperçu des dernières. */
export function NotificationBell() {
  const { pathname } = useLocation()
  const { notify } = useToast()
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  // Ouvert sur une page donnée : naviguer referme le panneau.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === pathname
  const list = useNotifications(1, PREVIEW)
  const markRead = useMarkRead()
  useNotificationPolling()

  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpenAt(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpenAt(null)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const unread = list.data?.unread ?? 0
  const items = list.data?.items ?? []
  const close = () => setOpenAt(null)

  return (
    // Sur mobile, le panneau prend toute la largeur de la capsule.
    <div ref={containerRef} className="sm:relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={unread ? `Notifications, ${unread} non lue${unread > 1 ? 's' : ''}` : 'Notifications'}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpenAt(open ? null : pathname)}
        className="hover:bg-fill relative flex size-11 items-center justify-center rounded-lg"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread ? (
          <span
            aria-hidden="true"
            className="bg-emphasis text-on-emphasis ring-surface absolute top-1 right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[0.6875rem] font-semibold tabular-nums ring-2"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <section
          id={panelId}
          aria-label="Dernières notifications"
          className="animate-sheet-in bg-surface border-separator shadow-raised absolute top-full z-40 mt-2 overflow-hidden rounded-xl border p-2 max-sm:inset-x-0 sm:right-0 sm:w-96"
        >
          <div className="flex min-h-11 items-center justify-between gap-2 pl-3">
            <h2 className="text-headline font-semibold">Notifications</h2>
            {unread ? (
              <Button
                variant="plain"
                size="sm"
                loading={markRead.isPending}
                onClick={() =>
                  markRead.mutate(undefined, { onError: (error) => notify(errorMessage(error), 'error') })
                }
              >
                Tout marquer comme lu
              </Button>
            ) : null}
          </div>
          {list.isPending ? (
            <p className="text-body text-label-2 px-3 py-6">Chargement…</p>
          ) : list.isError ? (
            <div role="alert" className="flex flex-col items-start gap-3 px-3 py-4">
              <p className="text-body">{errorMessage(list.error)}</p>
              <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
                Réessayer
              </Button>
            </div>
          ) : items.length ? (
            <ul className="max-h-[min(28rem,60dvh)] overflow-y-auto overscroll-contain">
              {items.map((item) => (
                <li key={item.id}>
                  <NotificationItem item={item} onOpen={close} compact />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body text-label-2 px-3 py-6">
              Rien pour le moment. Les nouvelles de vos dossiers s’afficheront ici.
            </p>
          )}
          <Link
            to="/notifications"
            onClick={close}
            className="text-body text-accent hover:bg-fill mt-1 block rounded-2xl px-3 py-2.5 text-center font-semibold"
          >
            Voir toutes les notifications
          </Link>
        </section>
      ) : null}
    </div>
  )
}
