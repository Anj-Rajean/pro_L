import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

/** Gestionnaires présents dans tous les tests (restaurés après chaque test). */
export const defaultHandlers = [
  // Connexion Google désactivée par défaut, comme sur un serveur sans identifiants Google.
  http.get('/api/v1/auth/providers', () => HttpResponse.json({ google: false })),
]

export const server = setupServer(...defaultHandlers)
