import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import { aiCatalog } from './ai'
import { terms } from './legal'

/** Gestionnaires présents dans tous les tests (restaurés après chaque test). */
export const defaultHandlers = [
  http.get('/api/v1/matching/engineers', () => HttpResponse.json([])),
  http.get('/api/v1/demands/:id', () => HttpResponse.json({ id: 'dem-1', region: 'Analamanga' })),
  http.get('/api/v1/demands/:id/invitations', () => HttpResponse.json([])),
  http.get('/api/v1/demands/:id/applications', () => HttpResponse.json([])),
  http.get('/api/v1/projects/:id/estimates', () => HttpResponse.json([])),
  http.get('/api/v1/admin/matching/engineers/:id/verification/history', () => HttpResponse.json([])),
  // Connexion Google désactivée par défaut, comme sur un serveur sans identifiants Google.
  http.get('/api/v1/auth/providers', () => HttpResponse.json({ google: false })),
  http.get('/api/v1/legal/documents/terms/current', () => HttpResponse.json(terms())),
  http.get('/api/v1/legal/documents/terms/versions', () => HttpResponse.json([terms()])),
  http.get('/api/v1/notifications', () => HttpResponse.json({ items: [], total: 0, unread: 0 })),
  http.get('/api/v1/ai/catalog', () => HttpResponse.json(aiCatalog())),
  http.get('/api/v1/users/me/legal/status', () => HttpResponse.json({ up_to_date: true, pending: [] })),
]

export const server = setupServer(...defaultHandlers)
