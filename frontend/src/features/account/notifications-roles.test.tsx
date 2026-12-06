import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { adminUser, clientUser, engineerUser, renderAs } from '@/test/business'

import { NotificationsPage } from './NotificationsPage'

const prefs = http.get('/api/v1/users/me/notification-preferences', () =>
  HttpResponse.json({
    demand_updates: true,
    quote_updates: true,
    project_updates: true,
    product_news: false,
    security_alerts: true,
  }),
)

const render = (user: ReturnType<typeof clientUser>) =>
  renderAs(user, '/compte/notifications', '/compte/notifications', <NotificationsPage />, [prefs])

describe('Notifications par rôle', () => {
  it('client : devis disponible et mise à jour du chantier', async () => {
    render(clientUser())
    expect(await screen.findByRole('switch', { name: /Devis disponible/ })).toBeChecked()
    expect(screen.getByRole('switch', { name: /Mise à jour du chantier/ })).toBeInTheDocument()
  })

  it('ingénieur : nouvelle affectation et décision du client sur un devis', async () => {
    render(engineerUser())
    expect(await screen.findByRole('switch', { name: /Nouvelle affectation/ })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: /Décision du client sur un devis/ })).toBeInTheDocument()
  })

  it('administrateur : pas de réglages métier qu’il ne recevrait jamais', async () => {
    render(adminUser())
    expect(await screen.findByRole('switch', { name: /Nouveautés IOLTY/ })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: /Devis/ })).not.toBeInTheDocument()
  })
})
