import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { RequireAuth } from '@/routes/guards'
import { profile } from '@/test/fixtures'
import { authenticated, renderRoutes, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { DevicesPage } from './DevicesPage'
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

const enabled = {
  enabled: true,
  enabled_at: '2026-12-01T00:00:00Z',
  required_by_role: false,
  recovery_codes_remaining: 8,
}

describe('Sécurité — MFA activée', () => {
  it('désactive avec mot de passe et code, erreurs serveur reportées sur le champ', async () => {
    let status = enabled
    let attempts = 0
    server.use(
      http.get('/api/v1/auth/mfa/status', () => HttpResponse.json(status)),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/auth/mfa/disable', () => {
        attempts++
        if (attempts === 1)
          return HttpResponse.json(
            {
              error: {
                code: 'invalid_code',
                message: 'Code invalide.',
                fields: [{ field: 'code', message: 'Code invalide.' }],
              },
            },
            { status: 400 },
          )
        status = { ...enabled, enabled: false, recovery_codes_remaining: 0 }
        return HttpResponse.json({ message: 'ok' })
      }),
    )
    const { user } = renderAuthed('/compte/securite', <SecurityPage />)
    await user.click(await screen.findByRole('button', { name: 'Désactiver' }))
    const dialog = screen.getByRole('dialog', { name: 'Désactiver la double authentification' })
    await user.type(within(dialog).getByLabelText('Mot de passe', { exact: true }), 'Construire-2026')
    await user.type(within(dialog).getByLabelText('Code de l’application ou code de récupération'), '000000')
    await user.click(within(dialog).getByRole('button', { name: 'Désactiver' }))
    expect(await within(dialog).findByText('Code invalide.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Désactiver' }))
    expect(await screen.findByText('Double authentification désactivée.')).toBeInTheDocument()
    expect(await screen.findByText('Désactivée', { exact: true })).toBeInTheDocument()
  })

  it('régénère les codes de récupération et les affiche une seule fois', async () => {
    server.use(
      http.get('/api/v1/auth/mfa/status', () => HttpResponse.json(enabled)),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/auth/mfa/recovery/regenerate', () =>
        HttpResponse.json({ recovery_codes: Array.from({ length: 10 }, (_, i) => `CCCCC-2222${i}`) }),
      ),
    )
    const { user } = renderAuthed('/compte/securite', <SecurityPage />)
    await user.click(await screen.findByRole('button', { name: 'Nouveaux codes' }))
    const dialog = screen.getByRole('dialog', { name: 'Générer de nouveaux codes' })
    await user.type(within(dialog).getByLabelText('Mot de passe', { exact: true }), 'Construire-2026')
    await user.type(within(dialog).getByLabelText('Code de l’application ou code de récupération'), '123456')
    await user.click(within(dialog).getByRole('button', { name: 'Générer' }))
    const codes = await screen.findByRole('dialog', { name: 'Vos codes de récupération' })
    expect(within(codes).getByText('CCCCC-22220')).toBeInTheDocument()
    expect(within(codes).queryByRole('button', { name: 'Fermer la fenêtre' })).not.toBeInTheDocument()
    await user.click(within(codes).getByLabelText('J’ai conservé mes codes en lieu sûr.'))
    await user.click(within(codes).getByRole('button', { name: 'Terminé' }))
    await waitFor(() => expect(screen.queryByText('CCCCC-22220')).not.toBeInTheDocument())
  })

  it('change le mot de passe', async () => {
    let body: unknown = null
    server.use(
      http.get('/api/v1/auth/mfa/status', () => HttpResponse.json(enabled)),
      http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/auth/change-password', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ message: 'ok' })
      }),
    )
    const { user } = renderAuthed('/compte/securite', <SecurityPage />)
    await user.type(await screen.findByLabelText('Mot de passe actuel'), 'Construire-2026')
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Nouvelle-Toiture-2027')
    await user.type(screen.getByLabelText('Confirmation'), 'Nouvelle-Toiture-2027')
    await user.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }))
    expect(await screen.findByText(/Mot de passe modifié/)).toBeInTheDocument()
    expect(body).toEqual({
      current_password: 'Construire-2026',
      new_password: 'Nouvelle-Toiture-2027',
      new_password_confirm: 'Nouvelle-Toiture-2027',
    })
    expect(screen.getByLabelText('Mot de passe actuel')).toHaveValue('')
  })
})

describe('Photo de profil', () => {
  it('envoie l’image puis permet de la supprimer', async () => {
    let contentType: string | null = null
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      // Le corps multipart n'est pas relu ici (FormData de jsdom incompatible avec fetch de Node) :
      // l'envoi réel est vérifié de bout en bout par Playwright.
      http.post('/api/v1/users/me/avatar', ({ request }) => {
        contentType = request.headers.get('Content-Type')
        return HttpResponse.json(profile({ avatar_url: '/api/v1/media/avatars/cle' }))
      }),
      http.delete('/api/v1/users/me/avatar', () => HttpResponse.json(profile())),
    )
    const { user } = renderAuthed('/compte/informations', <PersonalInfoPage />)
    await user.upload(
      await screen.findByLabelText('Choisir une photo de profil'),
      new File(['png'], 'moi.png', { type: 'image/png' }),
    )
    expect(await screen.findByText('Photo mise à jour.')).toBeInTheDocument()
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/)
    expect(screen.getAllByRole('img', { name: 'Voahangy Randria' })[0]).toHaveAttribute(
      'src',
      '/api/v1/media/avatars/cle',
    )
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))
    expect(await screen.findByText('Photo supprimée.')).toBeInTheDocument()
  })

  it('affiche l’erreur renvoyée par le serveur (image invalide)', async () => {
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/users/me/avatar', () =>
        HttpResponse.json(
          { error: { code: 'invalid_image', message: 'Ce fichier n’est pas une image valide.' } },
          { status: 400 },
        ),
      ),
    )
    const { user } = renderAuthed('/compte/informations', <PersonalInfoPage />)
    await user.upload(
      await screen.findByLabelText('Choisir une photo de profil'),
      new File(['nope'], 'faux.png', { type: 'image/png' }),
    )
    expect(await screen.findByText('Ce fichier n’est pas une image valide.')).toBeInTheDocument()
  })

  it('demande un changement d’adresse email confirmé par mot de passe', async () => {
    let body: unknown = null
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/users/me/email-change', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ message: 'ok' }, { status: 202 })
      }),
    )
    const { user } = renderAuthed('/compte/informations', <PersonalInfoPage />)
    await user.click(await screen.findByRole('button', { name: 'Modifier' }))
    const dialog = screen.getByRole('dialog', { name: 'Modifier l’adresse email' })
    await user.type(within(dialog).getByLabelText('Nouvelle adresse'), 'Nouvelle@IOLTY.mg')
    await user.type(within(dialog).getByLabelText('Mot de passe actuel'), 'Construire-2026')
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer le lien' }))
    expect(
      await screen.findByText(/Un lien de confirmation a été envoyé à nouvelle@iolty.mg/),
    ).toBeInTheDocument()
    expect(body).toEqual({ new_email: 'nouvelle@iolty.mg', password: 'Construire-2026' })
  })
})

describe('Appareils — fermetures groupées', () => {
  const sessions = [
    {
      id: 'cur',
      device: 'Ordinateur',
      browser: 'Firefox',
      ip_address: null,
      created_at: '2026-12-05T08:00:00Z',
      last_activity_at: '2026-12-05T08:00:00Z',
      expires_at: '2026-12-12T08:00:00Z',
      current: true,
    },
    {
      id: 'tab',
      device: 'Tablette',
      browser: 'Safari',
      ip_address: null,
      created_at: '2026-12-01T08:00:00Z',
      last_activity_at: '2026-12-01T08:00:00Z',
      expires_at: '2026-12-08T08:00:00Z',
      current: false,
    },
  ]

  it('ferme les autres sessions', async () => {
    let closed = false
    server.use(
      http.get('/api/v1/users/me/sessions', () =>
        HttpResponse.json(closed ? sessions.slice(0, 1) : sessions),
      ),
      http.delete('/api/v1/users/me/sessions/others', () => {
        closed = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { user } = renderAuthed('/compte/appareils', <DevicesPage />)
    await user.click(await screen.findByRole('button', { name: 'Fermer les autres sessions' }))
    expect(
      await screen.findByText('1 session(s) seront fermées. Cet appareil reste connecté.'),
    ).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Fermer' }))
    expect(await screen.findByText('Les autres sessions ont été fermées.')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Fermer les autres sessions' })).toBeDisabled(),
    )
  })

  it('se déconnecter partout ramène à la connexion', async () => {
    server.use(
      http.get('/api/v1/users/me/sessions', () => HttpResponse.json(sessions)),
      http.post('/api/v1/auth/logout-all', () => new HttpResponse(null, { status: 204 })),
    )
    const { user } = renderAuthed('/compte/appareils', <DevicesPage />)
    await user.click(await screen.findByRole('button', { name: 'Se déconnecter partout' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tout déconnecter' }))
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  })
})
