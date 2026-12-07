import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'

import { GuestOnly } from '@/routes/guards'
import { authenticated, renderRoutes } from '@/test/render'
import { server } from '@/test/server'

import { GoogleCallbackPage } from './GoogleSignIn'
import { LoginPage } from './LoginPage'
import { MfaVerifyPage } from './MfaVerifyPage'
import { RegisterPage } from './RegisterPage'

const routes = [
  {
    element: <GuestOnly />,
    children: [
      { path: '/connexion', element: <LoginPage /> },
      { path: '/inscription', element: <RegisterPage /> },
      { path: '/connexion/google', element: <GoogleCallbackPage /> },
      { path: '/connexion/verification', element: <MfaVerifyPage /> },
    ],
  },
  { path: '/espace', element: <h1>Espace client</h1> },
  { path: '/compte-suspendu', element: <h1>Suspendu</h1> },
]

const enableGoogle = () =>
  server.use(http.get('/api/v1/auth/providers', () => HttpResponse.json({ google: true })))

const TICKET = 'ticket-google-0123456789abcdef'

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('Bouton « Continuer avec Google »', () => {
  it('est absent quand le serveur ne propose pas Google', async () => {
    let asked = false
    server.use(
      http.get('/api/v1/auth/providers', () => {
        asked = true
        return HttpResponse.json({ google: false })
      }),
    )
    renderRoutes(routes, '/connexion')
    expect(await screen.findByRole('button', { name: 'Se connecter' })).toBeInTheDocument()
    await waitFor(() => expect(asked).toBe(true))
    expect(screen.queryByRole('link', { name: 'Continuer avec Google' })).not.toBeInTheDocument()
  })

  it('mène au démarrage du flux côté serveur', async () => {
    enableGoogle()
    renderRoutes(routes, '/connexion')
    const link = await screen.findByRole('link', { name: 'Continuer avec Google' })
    expect(link).toHaveAttribute('href', '/api/v1/auth/google/start')
  })

  it('affiche le motif d’un retour refusé', async () => {
    enableGoogle()
    renderRoutes(routes, '/connexion?google=other_account')
    expect(
      await screen.findByText('Ce compte IOLTY est déjà associé à un autre compte Google.'),
    ).toBeInTheDocument()
  })

  it('exige les conditions d’utilisation pour créer un compte', async () => {
    enableGoogle()
    const { user } = renderRoutes(routes, '/inscription?google=cgu')
    expect(await screen.findByText(/Aucun compte IOLTY n’existe encore/)).toBeInTheDocument()
    const link = await screen.findByRole('link', { name: 'Continuer avec Google' })
    expect(link).toHaveAttribute('href', '/api/v1/auth/google/start')
    await user.click(link)
    expect(
      screen.getByText('Acceptez d’abord les conditions d’utilisation pour créer votre compte avec Google.'),
    ).toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: /J’ai lu et j’accepte/ }))
    expect(link).toHaveAttribute(
      'href',
      '/api/v1/auth/google/start?accept_terms=true&terms_version_id=v-terms-1',
    )
    expect(screen.queryByText(/Acceptez d’abord les conditions/)).not.toBeInTheDocument()
  })
})

describe('Retour de Google', () => {
  it('échange le ticket, retire le fragment et ouvre la session', async () => {
    let sent: unknown = null
    server.use(
      http.post('/api/v1/auth/google/complete', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(authenticated())
      }),
    )
    window.history.replaceState(null, '', `/connexion/google#token=${TICKET}`)
    renderRoutes(routes, '/connexion/google')
    expect(await screen.findByRole('heading', { name: 'Espace client' })).toBeInTheDocument()
    expect(sent).toEqual({ token: TICKET })
    expect(window.location.hash).toBe('')
  })

  it('conduit au second facteur quand la MFA est active', async () => {
    server.use(
      http.post('/api/v1/auth/google/complete', () =>
        HttpResponse.json({ status: 'mfa_required', challenge_token: 'defi', expires_at: '' }),
      ),
    )
    window.history.replaceState(null, '', `/connexion/google#token=${TICKET}`)
    const { router } = renderRoutes(routes, '/connexion/google')
    await waitFor(() => expect(router.state.location.pathname).toBe('/connexion/verification'))
  })

  it('signale un ticket expiré', async () => {
    server.use(
      http.post('/api/v1/auth/google/complete', () =>
        HttpResponse.json(
          { error: { code: 'invalid_token', message: 'Connexion Google expirée. Recommencez.' } },
          { status: 400 },
        ),
      ),
    )
    window.history.replaceState(null, '', `/connexion/google#token=${TICKET}`)
    renderRoutes(routes, '/connexion/google')
    expect(await screen.findByText('Connexion Google expirée. Recommencez.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à la connexion' })).toBeInTheDocument()
  })

  it('oriente un compte devenu indisponible', async () => {
    server.use(
      http.post('/api/v1/auth/google/complete', () =>
        HttpResponse.json(
          { error: { code: 'account_unavailable', message: 'Ce compte ne peut pas se connecter.' } },
          { status: 403 },
        ),
      ),
    )
    window.history.replaceState(null, '', `/connexion/google#token=${TICKET}`)
    renderRoutes(routes, '/connexion/google')
    expect(await screen.findByRole('heading', { name: 'Suspendu' })).toBeInTheDocument()
  })

  it('refuse un lien sans ticket', async () => {
    renderRoutes(routes, '/connexion/google')
    expect(await screen.findByText('Lien de connexion invalide.')).toBeInTheDocument()
  })
})
