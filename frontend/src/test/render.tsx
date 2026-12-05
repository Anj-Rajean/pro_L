import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router'

import { ToastProvider } from '@/components/ui/Toast'
import { AuthProvider } from '@/lib/auth'
import { createQueryClient } from '@/lib/queryClient'
import type { SessionUser } from '@/lib/types'

export function renderRoutes(routes: RouteObject[], initialPath: string) {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] })
  const queryClient = createQueryClient()
  const user = userEvent.setup()
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { ...utils, router, user, queryClient }
}

export function renderPage(element: ReactElement, path = '/') {
  return renderRoutes(
    [
      { path, element },
      { path: '*', element: <p>autre page</p> },
    ],
    path,
  )
}

export const sessionUser = (overrides: Partial<SessionUser> = {}): SessionUser => ({
  id: '00000000-0000-4000-8000-000000000001',
  email: 'client@iolty.mg',
  first_name: 'Voahangy',
  last_name: 'Randria',
  role_code: 'CLIENT',
  role_name: 'Client',
  role_kind: 'CLIENT',
  permissions: ['profile.read', 'profile.update', 'security.manage'],
  avatar_url: null,
  mfa_enabled: false,
  ...overrides,
})

export const authenticated = (user: SessionUser = sessionUser()) => ({
  status: 'authenticated' as const,
  access_token: 'jeton-acces',
  token_type: 'bearer' as const,
  expires_at: new Date(Date.now() + 900_000).toISOString(),
  user,
  recovery_codes_remaining: null,
})

/** Simule la présence du cookie CSRF (posé par le serveur avec le cookie de session). */
export function setCsrfCookie(value = 'csrf-test') {
  document.cookie = `iolty_csrf=${value}; path=/`
}
