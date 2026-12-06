import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { RequireAuth } from '@/routes/guards'
import { profile } from '@/test/fixtures'
import { authenticated, renderRoutes, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { DevicesPage } from './DevicesPage'
import { NotificationsPage } from './NotificationsPage'
import { PersonalInfoPage } from './PersonalInfoPage'
import { SecurityPage } from './SecurityPage'

function renderAuthed(path: string, element: React.ReactElement) {
  setCsrfCookie()
  server.use(http.post('/api/v1/auth/refresh', () => HttpResponse.json(authenticated())))
  return renderRoutes(
    [
      { element: <RequireAuth />, children: [{ path, element }] },
      { path: '/connexion', element: <h1>Connexion</h1> },
    ],
    path,
  )
}

describe('Informations personnelles', () => {
  it('valide la région et le code postal puis envoie un téléphone normalisé', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.patch('/api/v1/users/me', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(profile({ phone: '+261341234567' }))
      }),
    )
    const { user } = renderAuthed('/compte/informations', <PersonalInfoPage />)
    const postal = await screen.findByLabelText('Code postal')
    await user.type(postal, '12')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Le code postal comporte 3 chiffres.')).toBeInTheDocument()
    expect(body).toEqual({})

    await user.clear(postal)
    await user.type(postal, '101')
    await user.selectOptions(screen.getByLabelText('Région'), 'Analamanga')
    await user.type(screen.getByLabelText('Téléphone'), '034 12 345 67')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Informations enregistrées.')).toBeInTheDocument()
    expect(body).toEqual({
      first_name: 'Voahangy',
      last_name: 'Randria',
      phone: '+261341234567',
      client_profile: { address: null, city: null, region: 'Analamanga', postal_code: '101' },
    })
  })

  it('refuse une photo trop lourde ou d’un format non pris en charge sans appeler l’API', async () => {
    server.use(http.get('/api/v1/users/me', () => HttpResponse.json(profile())))
    renderAuthed('/compte/informations', <PersonalInfoPage />)
    // applyAccept: false simule un fichier choisi malgré le filtre du sélecteur.
    const user = userEvent.setup({ applyAccept: false })
    const input = await screen.findByLabelText('Choisir une photo de profil')
    await user.upload(input, new File(['x'], 'doc.gif', { type: 'image/gif' }))
    expect(await screen.findByText('Formats acceptés : JPEG, PNG ou WebP.')).toBeInTheDocument()
    await user.upload(
      input,
      new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }),
    )
    expect(await screen.findByText('La photo ne doit pas dépasser 2 Mo.')).toBeInTheDocument()
  })
})

describe('Sécurité', () => {
  it('active la MFA : mot de passe, QR code, code, puis codes de récupération affichés une fois', async () => {
    let status = {
      enabled: false,
      enabled_at: null as string | null,
      required_by_role: false,
      recovery_codes_remaining: 0,
    }
    server.use(
      http.get('/api/v1/auth/mfa/status', () => HttpResponse.json(status)),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/auth/mfa/setup', () =>
        HttpResponse.json({
          secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
          otpauth_uri: 'otpauth://totp/IOLTY:x?secret=JBSWY3DPEHPK3PXP',
        }),
      ),
      http.post('/api/v1/auth/mfa/enable', () => {
        status = {
          enabled: true,
          enabled_at: '2026-12-05T08:00:00Z',
          required_by_role: false,
          recovery_codes_remaining: 10,
        }
        return HttpResponse.json({ recovery_codes: Array.from({ length: 10 }, (_, i) => `AAAAA-0000${i}`) })
      }),
    )
    const { user } = renderAuthed('/compte/securite', <SecurityPage />)
    await user.click(await screen.findByRole('button', { name: 'Activer' }))
    const dialog = screen.getByRole('dialog', { name: 'Activer la double authentification' })
    await user.type(within(dialog).getByLabelText('Mot de passe', { exact: true }), 'Construire-2026')
    await user.click(within(dialog).getByRole('button', { name: 'Continuer' }))
    expect(await within(dialog).findByLabelText('Clé secrète')).toHaveTextContent('JBSW Y3DP')
    expect(
      within(dialog).getByTitle('QR code d’activation de la double authentification'),
    ).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Code à 6 chiffres'), '123456')

    const codes = await screen.findByRole('list', { name: 'Codes de récupération' })
    expect(within(codes).getAllByRole('listitem')).toHaveLength(10)
    const done = screen.getByRole('button', { name: 'Terminé' })
    expect(done).toBeDisabled()
    await user.click(screen.getByLabelText('J’ai conservé mes codes en lieu sûr.'))
    await user.click(done)
    expect(await screen.findByText('Activée', { exact: true })).toBeInTheDocument()
  })

  it('MFA imposée par le rôle : pas de désactivation possible', async () => {
    server.use(
      http.get('/api/v1/auth/mfa/status', () =>
        HttpResponse.json({
          enabled: true,
          enabled_at: '2026-12-01T00:00:00Z',
          required_by_role: true,
          recovery_codes_remaining: 2,
        }),
      ),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
    )
    renderAuthed('/compte/securite', <SecurityPage />)
    expect(
      await screen.findByText('La double authentification est obligatoire pour votre rôle.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Désactiver' })).not.toBeInTheDocument()
    expect(screen.getByText('Codes de récupération bientôt épuisés')).toBeInTheDocument()
  })

  it('changement de mot de passe : refuse un nouveau mot de passe identique', async () => {
    server.use(
      http.get('/api/v1/auth/mfa/status', () =>
        HttpResponse.json({
          enabled: false,
          enabled_at: null,
          required_by_role: false,
          recovery_codes_remaining: 0,
        }),
      ),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
    )
    const { user } = renderAuthed('/compte/securite', <SecurityPage />)
    await user.type(await screen.findByLabelText('Mot de passe actuel'), 'Construire-2026')
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Construire-2026')
    await user.type(screen.getByLabelText('Confirmation'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }))
    expect(await screen.findByText('Choisissez un mot de passe différent de l’actuel.')).toBeInTheDocument()
  })
})

describe('Appareils', () => {
  it('ferme une autre session après confirmation', async () => {
    let sessions = [
      {
        id: 'cur',
        device: 'Ordinateur',
        browser: 'Firefox',
        ip_address: '1.1.1.1',
        created_at: '2026-12-05T08:00:00Z',
        last_activity_at: '2026-12-05T08:00:00Z',
        expires_at: '2026-12-12T08:00:00Z',
        current: true,
      },
      {
        id: 'old',
        device: 'Mobile',
        browser: 'Chrome',
        ip_address: '2.2.2.2',
        created_at: '2026-12-01T08:00:00Z',
        last_activity_at: '2026-12-01T08:00:00Z',
        expires_at: '2026-12-08T08:00:00Z',
        current: false,
      },
    ]
    server.use(
      http.get('/api/v1/users/me/sessions', () => HttpResponse.json(sessions)),
      http.delete('/api/v1/users/me/sessions/old', () => {
        sessions = sessions.filter((s) => s.id !== 'old')
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { user } = renderAuthed('/compte/appareils', <DevicesPage />)
    expect(await screen.findByText('Cet appareil')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Fermer la session Chrome/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByText(/Chrome · Mobile/)).not.toBeInTheDocument())
    expect(screen.getByText('Session fermée.')).toBeInTheDocument()
  })
})

describe('Notifications', () => {
  it('annule la modification optimiste si le serveur refuse', async () => {
    server.use(
      http.get('/api/v1/users/me/notification-preferences', () =>
        HttpResponse.json({
          demand_updates: true,
          quote_updates: true,
          project_updates: true,
          product_news: false,
          security_alerts: true,
        }),
      ),
      http.patch('/api/v1/users/me/notification-preferences', () =>
        HttpResponse.json({ error: { code: 'x', message: 'Enregistrement impossible.' } }, { status: 500 }),
      ),
    )
    const { user } = renderAuthed('/compte/notifications', <NotificationsPage />)
    const sw = await screen.findByRole('switch', { name: 'Nouveautés IOLTY' })
    await user.click(sw)
    expect(await screen.findByText('Enregistrement impossible.')).toBeInTheDocument()
    expect(sw).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('switch', { name: 'Alertes de sécurité' })).toBeDisabled()
  })
})
