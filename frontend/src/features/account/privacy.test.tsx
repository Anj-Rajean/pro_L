import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/navigation', () => ({ hardNavigate: vi.fn() }))

import { AccountDeletedPage } from '@/features/auth/StatusPages'
import { hardNavigate } from '@/lib/navigation'
import { UserDetailPage } from '@/features/admin/UserDetailPage'
import { RequireAuth } from '@/routes/guards'
import { renderAdmin } from '@/test/admin'
import { profile, userDetail } from '@/test/fixtures'
import { authenticated, renderRoutes, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { DataPage } from './DataPage'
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

const securityHandlers = (me = profile()) => [
  http.get('/api/v1/auth/mfa/status', () =>
    HttpResponse.json({
      enabled: false,
      enabled_at: null,
      required_by_role: false,
      recovery_codes_remaining: 0,
    }),
  ),
  http.get('/api/v1/users/me/login-history', () => HttpResponse.json([])),
  http.get('/api/v1/users/me', () => HttpResponse.json(me)),
]

describe('Mes données : export', () => {
  it('télécharge le fichier JSON de mes données', async () => {
    const created = vi.fn<(blob: Blob) => string>(() => 'blob:donnees')
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.get('/api/v1/users/me/export', () => HttpResponse.json({ format: 'iolty-export', version: 1 })),
    )
    const { user } = renderAuthed('/compte/donnees', <DataPage />)
    await user.click(await screen.findByRole('button', { name: 'Télécharger mes données' }))
    expect(await screen.findByText('Vos données ont été téléchargées.')).toBeInTheDocument()
    const anchor = click.mock.contexts[0] as HTMLAnchorElement
    expect(anchor.download).toMatch(/^iolty-mes-donnees-\d{4}-\d{2}-\d{2}\.json$/)
    expect(created).toHaveBeenCalledOnce()
    click.mockRestore()
  })

  it('signale la limite d’exports', async () => {
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.get('/api/v1/users/me/export', () =>
        HttpResponse.json(
          { error: { code: 'rate_limited', message: 'Trop de tentatives. Réessayez plus tard.' } },
          { status: 429 },
        ),
      ),
    )
    const { user } = renderAuthed('/compte/donnees', <DataPage />)
    await user.click(await screen.findByRole('button', { name: 'Télécharger mes données' }))
    expect(await screen.findByText('Trop de tentatives. Réessayez plus tard.')).toBeInTheDocument()
  })
})

describe('Mes données : suppression du compte', () => {
  it('exige mot de passe et confirmation, puis déconnecte', async () => {
    let body: unknown = null
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/users/me/delete', async ({ request }) => {
        body = await request.json()
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { user } = renderAuthed('/compte/donnees', <DataPage />)
    await user.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }))
    const dialog = screen.getByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Supprimer mon compte' })
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Mot de passe'), 'Construire-2026')
    await user.type(within(dialog).getByLabelText('Saisissez SUPPRIMER pour confirmer'), 'supprimer')
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/compte-supprime'))
    expect(body).toEqual({ password: 'Construire-2026', confirmation: 'supprimer' })
  })

  it('explique un refus (dossier en cours) sans fermer la boîte', async () => {
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/users/me/delete', () =>
        HttpResponse.json(
          {
            error: {
              code: 'account_in_use',
              message: 'Suppression impossible pour l’instant : 1 projet(s) non clôturé(s).',
            },
          },
          { status: 409 },
        ),
      ),
    )
    const { user } = renderAuthed('/compte/donnees', <DataPage />)
    await user.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Mot de passe'), 'Construire-2026')
    await user.type(within(dialog).getByLabelText('Saisissez SUPPRIMER pour confirmer'), 'SUPPRIMER')
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer mon compte' }))
    expect(await within(dialog).findByText(/1 projet\(s\) non clôturé\(s\)/)).toBeInTheDocument()
  })

  it('affiche l’erreur de mot de passe', async () => {
    server.use(
      http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
      http.post('/api/v1/users/me/delete', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              fields: [{ field: 'password', message: 'Mot de passe incorrect.' }],
            },
          },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderAuthed('/compte/donnees', <DataPage />)
    await user.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Mot de passe'), 'faux')
    await user.type(within(dialog).getByLabelText('Saisissez SUPPRIMER pour confirmer'), 'SUPPRIMER')
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer mon compte' }))
    expect(await within(dialog).findByText('Mot de passe incorrect.')).toBeInTheDocument()
  })

  it('compte Google sans mot de passe : propose d’en définir un', async () => {
    let asked: unknown = null
    server.use(
      http.get('/api/v1/users/me', () =>
        HttpResponse.json(profile({ has_password: false, google_linked: true })),
      ),
      http.post('/api/v1/auth/forgot-password', async ({ request }) => {
        asked = await request.json()
        return HttpResponse.json({ message: 'ok' }, { status: 202 })
      }),
    )
    const { user } = renderAuthed('/compte/donnees', <DataPage />)
    await user.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByLabelText('Mot de passe')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Supprimer mon compte' })).toBeDisabled()
    await user.click(
      within(dialog).getByRole('button', { name: 'Recevoir un lien pour définir un mot de passe' }),
    )
    expect(
      await within(dialog).findByText(/Un lien pour définir votre mot de passe a été envoyé/),
    ).toBeInTheDocument()
    expect(asked).toEqual({ email: 'client@iolty.mg' })
  })
})

describe('Page « Compte supprimé »', () => {
  it('confirme la suppression et renvoie à l’accueil', async () => {
    renderRoutes([{ path: '/compte-supprime', element: <AccountDeletedPage /> }], '/compte-supprime')
    expect(await screen.findByRole('heading', { name: 'Compte supprimé' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à l’accueil' })).toHaveAttribute('href', '/')
  })
})

describe('Sécurité : connexion Google', () => {
  it('dissocie un compte Google associé', async () => {
    server.use(
      ...securityHandlers(profile({ google_linked: true })),
      http.delete('/api/v1/users/me/google', () => HttpResponse.json(profile({ google_linked: false }))),
    )
    const { user } = renderAuthed('/compte/securite', <SecurityPage />)
    expect(await screen.findByText('Associée')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dissocier' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dissocier' }))
    expect(await screen.findByText('Compte Google dissocié.')).toBeInTheDocument()
  })

  it('sans mot de passe : pas de dissociation ni de formulaire de changement', async () => {
    server.use(...securityHandlers(profile({ google_linked: true, has_password: false })))
    renderAuthed('/compte/securite', <SecurityPage />)
    expect(await screen.findByRole('button', { name: 'Dissocier' })).toBeDisabled()
    expect(screen.getByText(/votre compte n’a pas encore de mot de passe/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Mot de passe actuel')).not.toBeInTheDocument()
  })

  it('n’affiche rien si Google n’est ni configuré ni associé', async () => {
    server.use(...securityHandlers())
    renderAuthed('/compte/securite', <SecurityPage />)
    expect(await screen.findByLabelText('Mot de passe actuel')).toBeInTheDocument()
    expect(screen.queryByText('Connexion avec Google')).not.toBeInTheDocument()
  })
})

describe('Administration : effacement des données', () => {
  it('efface les données d’un compte désactivé avec le mot de passe de l’admin', async () => {
    let current = userDetail({ status: 'deactivated' })
    let body: unknown = null
    const { user } = renderAdmin(
      '/admin/utilisateurs/u-eng',
      '/admin/utilisateurs/:id',
      <UserDetailPage />,
      undefined,
      [
        http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(current)),
        http.post('/api/v1/admin/users/u-eng/anonymize', async ({ request }) => {
          body = await request.json()
          current = {
            ...current,
            first_name: 'Utilisateur',
            last_name: 'supprimé',
            anonymized_at: '2026-12-06T10:00:00Z',
          }
          return HttpResponse.json(current)
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Actions sur le compte' }))
    await user.click(screen.getByRole('menuitem', { name: 'Effacer les données personnelles' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Votre mot de passe'), 'Construire-2026')
    await user.click(within(dialog).getByRole('button', { name: 'Effacer définitivement' }))
    expect(await screen.findByText('Données personnelles effacées.')).toBeInTheDocument()
    expect(body).toEqual({ password: 'Construire-2026' })
    expect(screen.getByText(/Données effacées le/)).toBeInTheDocument()
    // Plus aucune action sur un compte effacé.
    expect(screen.queryByRole('button', { name: 'Actions sur le compte' })).not.toBeInTheDocument()
  })

  it('n’est proposé que pour un compte désactivé', async () => {
    const { user } = renderAdmin(
      '/admin/utilisateurs/u-eng',
      '/admin/utilisateurs/:id',
      <UserDetailPage />,
      undefined,
      [http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(userDetail()))],
    )
    await user.click(await screen.findByRole('button', { name: 'Actions sur le compte' }))
    expect(
      screen.queryByRole('menuitem', { name: 'Effacer les données personnelles' }),
    ).not.toBeInTheDocument()
  })
})
