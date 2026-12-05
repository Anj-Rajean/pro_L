import { http, HttpResponse, type RequestHandler } from 'msw'
import type { ReactElement } from 'react'

import { RequireAuth } from '@/routes/guards'

import { roles } from './fixtures'
import { authenticated, renderRoutes, sessionUser, setCsrfCookie } from './render'
import { server } from './server'

/** Permissions d'un administrateur complet, pour les tests des pages d'administration. */
export const ADMIN_PERMS = [
  'users.read',
  'users.update',
  'users.suspend',
  'users.activate',
  'users.change_role',
  'users.create',
  'sessions.revoke',
  'mfa.reset',
  'roles.read',
  'roles.manage',
  'permissions.manage',
]

/** `handlers` : gestionnaires propres au test, prioritaires sur ceux par défaut. */
export function renderAdmin(
  path: string,
  pattern: string,
  element: ReactElement,
  perms = ADMIN_PERMS,
  handlers: RequestHandler[] = [],
) {
  setCsrfCookie()
  server.use(
    http.post('/api/v1/auth/refresh', () =>
      HttpResponse.json(
        authenticated(
          sessionUser({
            id: 'u-admin',
            role_kind: 'ADMIN',
            role_code: 'ADMIN',
            role_name: 'Administrateur',
            permissions: perms,
          }),
        ),
      ),
    ),
    http.get('/api/v1/admin/roles', () => HttpResponse.json(roles)),
  )
  server.use(...handlers)
  return renderRoutes(
    [
      { element: <RequireAuth />, children: [{ path: pattern, element }] },
      { path: '/connexion', element: <h1>Connexion</h1> },
    ],
    path,
  )
}
