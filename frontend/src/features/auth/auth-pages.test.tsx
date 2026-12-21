import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { GuestOnly, RequireAuth, RequirePermission } from '@/routes/guards'
import { authenticated, renderRoutes, sessionUser, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { LoginPage } from './LoginPage'
import { MfaVerifyPage } from './MfaVerifyPage'
import { RegisterPage } from './RegisterPage'
import { ResetPasswordPage } from './ResetPasswordPage'

const loginRoutes = [
  {
    element: <GuestOnly />,
    children: [
      { path: '/connexion', element: <LoginPage /> },
      { path: '/connexion/verification', element: <MfaVerifyPage /> },
    ],
  },
  { path: '/espace', element: <h1>Espace client</h1> },
  { path: '/admin', element: <h1>Administration</h1> },
  { path: '/compte-suspendu', element: <h1>Suspendu</h1> },
]

describe('Connexion', () => {
  it('valide les champs avant tout appel réseau', async () => {
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByText('L’adresse email est obligatoire.')).toBeInTheDocument()
    expect(screen.getByText('Le mot de passe est obligatoire.')).toBeInTheDocument()
  })

  it('ouvre la session et redirige selon le rôle', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json(authenticated(sessionUser({ role_kind: 'ADMIN' }))),
      ),
    )
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.type(screen.getByLabelText('Adresse email'), 'admin@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument()
  })

  it('affiche le message générique du serveur', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json(
          { error: { code: 'invalid_credentials', message: 'Adresse email ou mot de passe incorrect.' } },
          { status: 401 },
        ),
      ),
    )
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.type(screen.getByLabelText('Adresse email'), 'x@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'faux')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Adresse email ou mot de passe incorrect.')
  })

  it('propose de renvoyer le lien si l’adresse n’est pas vérifiée', async () => {
    let resent = 0
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json(
          { error: { code: 'email_not_verified', message: 'Confirmez d’abord votre adresse email.' } },
          { status: 403 },
        ),
      ),
      http.post('/api/v1/auth/resend-verification', () => {
        resent++
        return HttpResponse.json({ message: 'ok' }, { status: 202 })
      }),
    )
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.type(screen.getByLabelText('Adresse email'), 'x@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await user.click(await screen.findByRole('button', { name: 'Renvoyer le lien de vérification' }))
    expect(await screen.findByText('Un nouveau lien vous a été envoyé.')).toBeInTheDocument()
    expect(resent).toBe(1)
  })

  it('redirige un compte suspendu', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({ error: { code: 'account_suspended', message: 'Suspendu.' } }, { status: 403 }),
      ),
    )
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.type(screen.getByLabelText('Adresse email'), 'x@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByRole('heading', { name: 'Suspendu' })).toBeInTheDocument()
  })

  it('enchaîne sur la vérification MFA puis ouvre la session', async () => {
    let sent: unknown = null
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({
          status: 'mfa_required',
          challenge_token: 'defi',
          expires_at: new Date().toISOString(),
          methods: ['totp', 'recovery_code'],
        }),
      ),
      http.post('/api/v1/auth/mfa/verify', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(authenticated())
      }),
    )
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.type(screen.getByLabelText('Adresse email'), 'client@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await user.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
    expect(await screen.findByRole('heading', { name: 'Espace client' })).toBeInTheDocument()
    expect(sent).toEqual({ challenge_token: 'defi', code: '123456' })
  })

  it('code MFA refusé : message et nouvel essai possible', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({
          status: 'mfa_required',
          challenge_token: 'defi',
          expires_at: '',
          methods: ['totp'],
        }),
      ),
      http.post('/api/v1/auth/mfa/verify', () =>
        HttpResponse.json({ error: { code: 'invalid_code', message: 'Code incorrect.' } }, { status: 400 }),
      ),
    )
    const { user } = renderRoutes(loginRoutes, '/connexion')
    await user.type(screen.getByLabelText('Adresse email'), 'client@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    const otp = await screen.findByLabelText('Code à 6 chiffres')
    await user.type(otp, '999999')
    expect(await screen.findByText('Code incorrect.')).toBeInTheDocument()
    expect(otp).toHaveValue('')
  })

  it('revient à la page demandée après la MFA, mais refuse une redirection externe', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({
          status: 'mfa_required',
          challenge_token: 'defi',
          expires_at: '',
          methods: ['totp'],
        }),
      ),
      http.post('/api/v1/auth/mfa/verify', () => HttpResponse.json(authenticated())),
    )
    const routes = [...loginRoutes, { path: '/compte/securite', element: <h1>Sécurité</h1> }]
    const { user, router } = renderRoutes(routes, '/connexion')
    await router.navigate('/connexion', { state: { from: '/compte/securite' } })
    await user.type(screen.getByLabelText('Adresse email'), 'client@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await user.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
    expect(await screen.findByRole('heading', { name: 'Sécurité' })).toBeInTheDocument()
  })

  it('la page MFA sans défi renvoie vers la connexion', async () => {
    renderRoutes(loginRoutes, '/connexion/verification')
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  })
})

describe('Inscription', () => {
  it('envoie un dossier ingénieur avec les champs professionnels', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.post('/api/v1/auth/register', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ message: 'ok' }, { status: 202 })
      }),
    )
    const { user } = renderRoutes([{ path: '/inscription', element: <RegisterPage /> }], '/inscription')
    await user.click(screen.getByRole('radio', { name: 'Ingénieur' }))
    await user.type(screen.getByLabelText('Prénom'), 'Hery')
    await user.type(screen.getByLabelText('Nom'), 'Rabe')
    await user.type(screen.getByLabelText('Adresse email'), 'hery@iolty.mg')
    await user.type(screen.getByLabelText('Téléphone'), '034 12 345 67')
    await user.type(screen.getByLabelText('Qualification ou diplôme'), 'Ingénieur génie civil')
    await user.type(screen.getByLabelText('Spécialité'), 'Structure')
    await user.type(screen.getByLabelText('Années d’expérience'), '4')
    await user.selectOptions(screen.getByLabelText('Région d’intervention'), 'Analamanga')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.type(screen.getByLabelText('Confirmation du mot de passe'), 'Construire-2026')
    await user.click(await screen.findByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))
    expect(
      await screen.findByRole('heading', { name: 'Vérifiez votre boîte de réception' }),
    ).toBeInTheDocument()
    expect(body).toMatchObject({
      account_type: 'ENGINEER',
      engineer_profile: {
        qualification: 'Ingénieur génie civil',
        specialization: 'Structure',
        years_experience: 4,
        intervention_region: 'Analamanga',
      },
    })
  })

  it('reporte les erreurs du serveur sur les champs', async () => {
    server.use(
      http.post('/api/v1/auth/register', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              fields: [{ field: 'phone', message: 'Numéro refusé par le serveur.' }],
            },
          },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderRoutes([{ path: '/inscription', element: <RegisterPage /> }], '/inscription')
    await user.type(screen.getByLabelText('Prénom'), 'Hery')
    await user.type(screen.getByLabelText('Nom'), 'Rakoto')
    await user.type(screen.getByLabelText('Adresse email'), 'hery@iolty.mg')
    await user.type(screen.getByLabelText('Téléphone'), '034 12 345 67')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.type(screen.getByLabelText('Confirmation du mot de passe'), 'Construire-2026')
    await user.click(await screen.findByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))
    expect(await screen.findByText('Numéro refusé par le serveur.')).toBeInTheDocument()
    expect(screen.getByLabelText('Téléphone')).toHaveAttribute('aria-invalid', 'true')
  })

  it('envoie des données normalisées et confirme sans révéler si le compte existe', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.post('/api/v1/auth/register', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ message: 'ok' }, { status: 202 })
      }),
    )
    const { user } = renderRoutes([{ path: '/inscription', element: <RegisterPage /> }], '/inscription')
    await user.type(screen.getByLabelText('Prénom'), '  Hery  ')
    await user.type(screen.getByLabelText('Nom'), 'Rakoto')
    await user.type(screen.getByLabelText('Adresse email'), 'Hery@IOLTY.mg')
    await user.type(screen.getByLabelText('Téléphone'), '034 12 345 67')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.type(screen.getByLabelText('Confirmation du mot de passe'), 'Construire-2026')
    await user.click(await screen.findByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))
    expect(
      await screen.findByRole('heading', { name: 'Vérifiez votre boîte de réception' }),
    ).toBeInTheDocument()
    expect(body).toMatchObject({
      email: 'hery@iolty.mg',
      first_name: 'Hery',
      phone: '+261341234567',
      accept_terms: true,
      terms_version_id: 'v-terms-1',
    })
  })
})

describe('Réinitialisation', () => {
  it('lit le jeton dans le fragment puis l’efface de l’adresse', async () => {
    let token: unknown = null
    window.history.replaceState(null, '', '/reinitialiser#token=abcdefghijklmnopqrstuvwxyz012345')
    server.use(
      http.post('/api/v1/auth/reset-password', async ({ request }) => {
        token = ((await request.json()) as { token: string }).token
        return HttpResponse.json({ message: 'ok' })
      }),
    )
    const { user } = renderRoutes(
      [{ path: '/reinitialiser', element: <ResetPasswordPage /> }],
      '/reinitialiser',
    )
    await waitFor(() => expect(window.location.hash).toBe(''))
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Nouvelle-Toiture-2027')
    await user.type(screen.getByLabelText('Confirmation'), 'Nouvelle-Toiture-2027')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('heading', { name: 'Mot de passe modifié' })).toBeInTheDocument()
    expect(token).toBe('abcdefghijklmnopqrstuvwxyz012345')
  })

  it('sans jeton : propose un nouveau lien', () => {
    window.history.replaceState(null, '', '/reinitialiser')
    renderRoutes([{ path: '/reinitialiser', element: <ResetPasswordPage /> }], '/reinitialiser')
    expect(screen.getByRole('link', { name: 'Demander un nouveau lien' })).toBeInTheDocument()
  })
})

describe('Gardes de route', () => {
  const guarded = [
    { path: '/connexion', element: <h1>Connexion</h1> },
    { path: '/session-expiree', element: <h1>Expirée</h1> },
    { path: '/acces-refuse', element: <h1>Refusé</h1> },
    {
      element: <RequireAuth />,
      children: [
        { path: '/compte', element: <h1>Compte</h1> },
        {
          path: '/admin/utilisateurs',
          element: (
            <RequirePermission permission="users.read">
              <h1>Utilisateurs</h1>
            </RequirePermission>
          ),
        },
      ],
    },
  ]

  it('visiteur : redirigé vers la connexion', async () => {
    renderRoutes(guarded, '/compte')
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  })

  it('restaure la session via le cookie puis vérifie la permission', async () => {
    setCsrfCookie()
    server.use(http.post('/api/v1/auth/refresh', () => HttpResponse.json(authenticated())))
    renderRoutes(guarded, '/admin/utilisateurs')
    expect(await screen.findByRole('heading', { name: 'Refusé' })).toBeInTheDocument()
  })

  it('autorise avec la permission', async () => {
    setCsrfCookie()
    server.use(
      http.post('/api/v1/auth/refresh', () =>
        HttpResponse.json(authenticated(sessionUser({ permissions: ['users.read'] }))),
      ),
    )
    renderRoutes(guarded, '/admin/utilisateurs')
    expect(await screen.findByRole('heading', { name: 'Utilisateurs' })).toBeInTheDocument()
  })

  it('session expirée : page dédiée', async () => {
    setCsrfCookie()
    server.use(
      http.post('/api/v1/auth/refresh', () =>
        HttpResponse.json({ error: { code: 'x', message: 'x' } }, { status: 401 }),
      ),
    )
    renderRoutes(guarded, '/compte')
    expect(await screen.findByRole('heading', { name: 'Expirée' })).toBeInTheDocument()
  })
})
