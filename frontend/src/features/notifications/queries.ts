import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { keys } from '@/features/business/queries'
import { api } from '@/lib/api'

export interface AppNotification {
  id: string
  topic: 'demand_updates' | 'quote_updates' | 'project_updates' | 'account_updates'
  title: string
  body: string
  path: string
  created_at: string
  read_at: string | null
}

export interface NotificationList {
  items: AppNotification[]
  total: number
  unread: number
}

export const PAGE_SIZE = 20
const ROOT = ['notifications'] as const
const POLL_MS = 60_000
const IDLE_MS = 5 * 60_000

export const useNotifications = (page = 1, pageSize = PAGE_SIZE, unreadOnly = false) =>
  useQuery({
    queryKey: [...ROOT, page, pageSize, unreadOnly],
    queryFn: () =>
      api<NotificationList>('/notifications', {
        query: { page, page_size: pageSize, unread_only: unreadOnly },
      }),
  })

/**
 * Actualise les notifications chaque minute et au retour sur l'onglet. S'arrête sans activité :
 * chaque requête prolonge la session, un écran abandonné ne doit pas la garder ouverte.
 */
export function useNotificationPolling() {
  const client = useQueryClient()
  useEffect(() => {
    let lastActivity = Date.now()
    const refresh = () => void client.invalidateQueries({ queryKey: ROOT })
    const onActivity = () => {
      const wasIdle = Date.now() - lastActivity > IDLE_MS
      lastActivity = Date.now()
      if (wasIdle) refresh()
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      lastActivity = Date.now()
      refresh()
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastActivity <= IDLE_MS) refresh()
    }, POLL_MS)
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    for (const name of events) document.addEventListener(name, onActivity, { passive: true })
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      for (const name of events) document.removeEventListener(name, onActivity)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [client])
}

/** Marque comme lue(s) : une notification, ou toutes sans identifiant. */
export function useMarkRead() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id?: string) =>
      api(id ? `/notifications/${id}/read` : '/notifications/read-all', { method: 'POST' }),
    onSettled: () => client.invalidateQueries({ queryKey: ROOT }),
  })
}

/** À l'ouverture d'une notification : la marque comme lue et recharge le dossier concerné. */
export function useOpenNotification() {
  const client = useQueryClient()
  const markRead = useMarkRead()
  return (item: AppNotification) => {
    if (!item.read_at) markRead.mutate(item.id)
    for (const queryKey of [keys.demandsAll, keys.quotesAll, keys.projectsAll])
      void client.invalidateQueries({ queryKey })
  }
}
