import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { clientUser, renderAs } from '@/test/business'

import { InboxPage } from './InboxPage'
import { NotificationBell } from './NotificationBell'
import type { AppNotification } from './queries'

const item = (id: string, overrides: Partial<AppNotification> = {}): AppNotification => ({
  id,
  topic: 'quote_updates',
  title: `Nouveau devis ${id}`,
  body: 'Le devis de votre demande DEM-00001 est disponible.',
  path: '/devis/q-1',
  created_at: new Date().toISOString(),
  read_at: null,
  ...overrides,
})

/** Petit serveur en mémoire : les lectures modifient vraiment la liste. */
function inbox(items: AppNotification[]) {
  const calls: string[] = []
  const read = (n: AppNotification) => (n.read_at ??= new Date().toISOString())
  const handlers = [
    http.get('/api/v1/notifications', ({ request }) => {
      const q = new URL(request.url).searchParams
      calls.push(q.toString())
      const size = Number(q.get('page_size'))
      const start = (Number(q.get('page')) - 1) * size
      const kept = q.get('unread_only') === 'true' ? items.filter((n) => !n.read_at) : items
      return HttpResponse.json({
        items: kept.slice(start, start + size),
        total: kept.length,
        unread: items.filter((n) => !n.read_at).length,
      })
    }),
    http.post('/api/v1/notifications/read-all', () => {
      items.forEach(read)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post('/api/v1/notifications/:id/read', ({ params }) => {
      items.filter((n) => n.id === params.id).forEach(read)
      return new HttpResponse(null, { status: 204 })
    }),
  ]
  return { calls, handlers }
}

const quotePage = [{ path: '/devis/:id', element: <h1>Page du devis</h1> }]

describe('Cloche de notifications', () => {
  afterEach(() => vi.useRealTimers())

  it('affiche le nombre de non lues, ouvre le dossier et le marque comme lu', async () => {
    const items = [item('A'), item('B', { read_at: '2026-12-01T08:00:00Z' })]
    const { handlers } = inbox(items)
    const { user, router } = renderAs(
      clientUser(),
      '/espace',
      '/espace',
      <NotificationBell />,
      handlers,
      quotePage,
    )
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 non lue' }))
    const panel = screen.getByRole('region', { name: 'Dernières notifications' })
    expect(within(panel).getByRole('link', { name: /Non lue :\s*Nouveau devis A/ })).toBeInTheDocument()
    await user.click(within(panel).getByRole('link', { name: /Nouveau devis A/ }))
    expect(router.state.location.pathname).toBe('/devis/q-1')
    await waitFor(() => expect(items[0]?.read_at).not.toBeNull())
  })

  it('« Tout marquer comme lu » vide le compteur ; Échap referme et rend le focus', async () => {
    const { handlers } = inbox([item('A'), item('B')])
    const { user } = renderAs(clientUser(), '/espace', '/espace', <NotificationBell />, handlers)
    await user.click(await screen.findByRole('button', { name: 'Notifications, 2 non lues' }))
    await user.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }))
    const bell = await screen.findByRole('button', { name: 'Notifications' })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(bell).toHaveFocus()
  })

  it('s’actualise chaque minute, puis s’arrête sans activité pour laisser la session expirer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { calls, handlers } = inbox([])
    renderAs(clientUser(), '/espace', '/espace', <NotificationBell />, handlers)
    await screen.findByRole('button', { name: 'Notifications' })
    await waitFor(() => expect(calls).toHaveLength(1))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    await waitFor(() => expect(calls).toHaveLength(2))
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
    const stopped = calls.length
    expect(stopped).toBeLessThanOrEqual(7)
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
    expect(calls).toHaveLength(stopped)
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect(calls).toHaveLength(stopped + 1))
  })
})

describe('Page des notifications', () => {
  it('filtre les non lues, pagine et revient à une page existante après lecture', async () => {
    const items = Array.from({ length: 25 }, (_, i) => item(`n${i}`))
    const { handlers } = inbox(items)
    const { user } = renderAs(clientUser(), '/notifications', '/notifications', <InboxPage />, handlers)
    await user.click(await screen.findByRole('switch', { name: 'Non lues seulement' }))
    await user.click(await screen.findByRole('button', { name: 'Page suivante' }))
    expect(await screen.findByText('21–25 sur 25')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }))
    expect(await screen.findByText('Tout est lu')).toBeInTheDocument()
  })

  it('indique une liste vide et propose de réessayer après une erreur', async () => {
    let fail = true
    const { user } = renderAs(clientUser(), '/notifications', '/notifications', <InboxPage />, [
      http.get('/api/v1/notifications', () =>
        fail
          ? HttpResponse.json({ error: { code: 'bad', message: 'Service indisponible.' } }, { status: 400 })
          : HttpResponse.json({ items: [], total: 0, unread: 0 }),
      ),
    ])
    expect(await screen.findByRole('alert')).toHaveTextContent('Service indisponible.')
    fail = false
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Aucune notification')).toBeInTheDocument()
  })
})
