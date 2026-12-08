import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { routes } from '@/routes/router'
import { authenticated, renderRoutes, sessionUser } from '@/test/render'
import { server } from '@/test/server'

const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345'
const at = (path: string) => {
  window.history.replaceState(null, '', `${path}#token=${TOKEN}`)
  return path
}

beforeEach(() => window.history.replaceState(null, '', '/'))

// Les pages sont chargées à la demande : leur premier chargement ne compte pas dans les délais.
beforeAll(() => import('@/routes/pages'), 30_000)

describe('Vérification de l’adresse', () => {
  it('succès', async () => {
    server.use(http.post('/api/v1/auth/verify-email', () => HttpResponse.json({ message: 'ok' })))
    renderRoutes(routes, at('/verifier-email'))
    expect(await screen.findByRole('heading', { name: 'Adresse confirmée' })).toBeInTheDocument()
  })

  it('lien expiré : message et renvoi', async () => {
    server.use(
      http.post('/api/v1/auth/verify-email', () =>
        HttpResponse.json(
          { error: { code: 'invalid_token', message: 'Ce lien est invalide ou a expiré.' } },
          { status: 400 },
        ),
      ),
      http.post('/api/v1/auth/resend-verification', () =>
        HttpResponse.json({ message: 'Si un compte existe, un lien a été envoyé.' }, { status: 202 }),
      ),
    )
    const { user } = renderRoutes(routes, at('/verifier-email'))
    expect(await screen.findByRole('heading', { name: 'Lien invalide' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Adresse email'), 'hery@iolty.mg')
    await user.click(screen.getByRole('button', { name: 'Renvoyer le lien' }))
    expect(await screen.findByText('Si un compte existe, un lien a été envoyé.')).toBeInTheDocument()
  })

  it('sans jeton', async () => {
    renderRoutes(routes, '/verifier-email')
    expect(await screen.findByRole('heading', { name: 'Lien invalide' })).toBeInTheDocument()
  })
})

describe('Changement d’adresse', () => {
  it('confirmation', async () => {
    server.use(http.post('/api/v1/users/me/email-change/confirm', () => HttpResponse.json({ message: 'ok' })))
    renderRoutes(routes, at('/confirmer-email'))
    expect(await screen.findByRole('heading', { name: 'Nouvelle adresse confirmée' })).toBeInTheDocument()
  })
  it('échec', async () => {
    server.use(
      http.post('/api/v1/users/me/email-change/confirm', () =>
        HttpResponse.json({ error: { code: 'x', message: 'Lien expiré.' } }, { status: 400 }),
      ),
    )
    renderRoutes(routes, at('/confirmer-email'))
    expect(await screen.findByText('Lien expiré.')).toBeInTheDocument()
  })
})

describe('Mot de passe oublié', () => {
  it('réponse générique', async () => {
    server.use(
      http.post('/api/v1/auth/forgot-password', () =>
        HttpResponse.json({ message: 'Si un compte existe, un email a été envoyé.' }, { status: 202 }),
      ),
    )
    const { user } = renderRoutes(routes, '/mot-de-passe-oublie')
    await user.type(await screen.findByLabelText('Adresse email'), 'hery@iolty.mg')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))
    expect(await screen.findByText(/Si un compte existe/)).toBeInTheDocument()
  })
})

describe('Invitation', () => {
  it('aperçu, champs pré-remplis puis création du compte', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.get(`/api/v1/auth/invitations/${TOKEN}`, () =>
        HttpResponse.json({
          email: 'faly@iolty.mg',
          first_name: 'Faly',
          last_name: 'Andrianina',
          role_name: 'Ingénieur',
          expires_at: '2026-12-08T08:00:00Z',
        }),
      ),
      http.post('/api/v1/auth/invitations/accept', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ message: 'ok' }, { status: 201 })
      }),
    )
    const { user } = renderRoutes(routes, at('/invitation'))
    expect(await screen.findByRole('heading', { name: 'Bienvenue, Faly' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nom')).toHaveValue('Andrianina')
    await user.type(screen.getByLabelText('Choisissez un mot de passe'), 'Construire-2026')
    await user.type(screen.getByLabelText('Confirmation'), 'Construire-2026')
    await user.click(await screen.findByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))
    expect(await screen.findByRole('heading', { name: 'Compte créé' })).toBeInTheDocument()
    expect(body).toMatchObject({
      token: TOKEN,
      first_name: 'Faly',
      last_name: 'Andrianina',
      phone: null,
      accept_terms: true,
      terms_version_id: 'v-terms-1',
    })
  })

  it('invitation expirée', async () => {
    server.use(
      http.get(`/api/v1/auth/invitations/${TOKEN}`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_invitation', message: 'Cette invitation n’est plus valide.' } },
          { status: 404 },
        ),
      ),
    )
    renderRoutes(routes, at('/invitation'))
    expect(await screen.findByText('Cette invitation n’est plus valide.')).toBeInTheDocument()
  })
})

describe('Connexion avec MFA obligatoire', () => {
  it('enrôlement : QR code, code, codes de récupération, puis session', async () => {
    let confirmed = false
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({ status: 'mfa_enrollment_required', challenge_token: 'defi', expires_at: '' }),
      ),
      http.post('/api/v1/auth/mfa/enrollment/setup', () =>
        HttpResponse.json({
          secret: 'JBSWY3DPEHPK3PXP',
          otpauth_uri: 'otpauth://totp/IOLTY:a?secret=JBSWY3DPEHPK3PXP',
        }),
      ),
      http.post('/api/v1/auth/mfa/enrollment/confirm', () => {
        confirmed = true
        return HttpResponse.json({
          ...authenticated(sessionUser({ role_kind: 'ENGINEER', mfa_enabled: true })),
          recovery_codes: Array.from({ length: 10 }, (_, i) => `BBBBB-1111${i}`),
        })
      }),
    )
    const { user } = renderRoutes(routes, '/connexion')
    await user.type(await screen.findByLabelText('Adresse email'), 'faly@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(
      await screen.findByRole('heading', { name: 'Activez la double authentification' }),
    ).toBeInTheDocument()
    await user.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
    expect(
      await screen.findByRole('heading', { name: 'Conservez vos codes de récupération' }),
    ).toBeInTheDocument()
    expect(confirmed).toBe(true)
    const next = screen.getByRole('button', { name: 'Continuer' })
    expect(next).toBeDisabled()
    await user.click(screen.getByLabelText('J’ai conservé mes codes en lieu sûr.'))
    await user.click(next)
    expect(await screen.findByRole('heading', { name: 'Bonjour, Voahangy' })).toBeInTheDocument()
  })

  it('code de récupération : session ouverte et alerte si peu de codes', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({
          status: 'mfa_required',
          challenge_token: 'defi',
          expires_at: '',
          methods: ['totp', 'recovery_code'],
        }),
      ),
      http.post('/api/v1/auth/mfa/recovery/verify', () =>
        HttpResponse.json({ ...authenticated(), recovery_codes_remaining: 2 }),
      ),
      http.get('/api/v1/auth/mfa/status', () =>
        HttpResponse.json({
          enabled: true,
          enabled_at: null,
          required_by_role: false,
          recovery_codes_remaining: 2,
        }),
      ),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
    )
    const { user } = renderRoutes(routes, '/connexion')
    await user.type(await screen.findByLabelText('Adresse email'), 'client@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await user.click(await screen.findByRole('link', { name: 'Utiliser un code de récupération' }))
    await user.type(await screen.findByLabelText('Code de récupération'), 'abc')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByText('Format attendu : XXXXX-XXXXX.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Code de récupération'))
    await user.type(screen.getByLabelText('Code de récupération'), 'abcde-12345')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Sécurité' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/Il vous reste 2 codes/)).toBeInTheDocument())
    expect(
      await within(screen.getByRole('main')).findByText('Codes de récupération bientôt épuisés'),
    ).toBeInTheDocument()
  })
})
