import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Invitation } from '@/lib/types'
import { RouteErrorPage } from '@/routes/RouteErrorPage'
import { renderAdmin } from '@/test/admin'
import { userDetail } from '@/test/fixtures'
import { server } from '@/test/server'

import { InvitationsPage } from './InvitationsPage'
import { UserDetailPage } from './UserDetailPage'

const invitation = (overrides: Partial<Invitation> = {}): Invitation => ({
  id: 'inv-1',
  email: 'tiana@iolty.mg',
  first_name: 'Tiana',
  last_name: 'Rabe',
  role: { id: 'r-eng', code: 'ENGINEER', name: 'Ingénieur', kind: 'ENGINEER' },
  status: 'pending',
  created_at: '2026-12-01T08:00:00Z',
  expires_at: '2026-12-04T08:00:00Z',
  accepted_at: null,
  invited_by: 'Hery Rakoto',
  ...overrides,
})

describe('Invitations — envoi, renvoi, révocation', () => {
  it('reporte l’erreur du serveur sur le champ puis envoie', async () => {
    let attempts = 0
    server.use(
      http.get('/api/v1/admin/invitations', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20 }),
      ),
      http.post('/api/v1/admin/invitations', () => {
        attempts++
        if (attempts === 1)
          return HttpResponse.json(
            {
              error: {
                code: 'email_taken',
                message: 'Un compte existe déjà avec cette adresse.',
                fields: [{ field: 'email', message: 'Un compte existe déjà avec cette adresse.' }],
              },
            },
            { status: 409 },
          )
        return HttpResponse.json(invitation(), { status: 201 })
      }),
    )
    const { user } = renderAdmin('/admin/invitations', '/admin/invitations', <InvitationsPage />)
    expect(await screen.findByText('Aucune invitation')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Inviter' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Prénom'), 'Tiana')
    await user.type(within(dialog).getByLabelText('Nom', { exact: true }), 'Rabe')
    await user.type(within(dialog).getByLabelText('Adresse email'), 'tiana@iolty.mg')
    await user.selectOptions(within(dialog).getByLabelText('Rôle'), 'r-eng')
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer l’invitation' }))
    expect(await within(dialog).findByText('Un compte existe déjà avec cette adresse.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Adresse email')).toHaveAttribute('aria-invalid', 'true')
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer l’invitation' }))
    expect(await screen.findByText('Invitation envoyée à tiana@iolty.mg.')).toBeInTheDocument()
  })

  it('filtre par statut, renvoie et révoque', async () => {
    const statuses: (string | null)[] = []
    let revoked = false
    server.use(
      http.get('/api/v1/admin/invitations', ({ request }) => {
        statuses.push(new URL(request.url).searchParams.get('status'))
        return HttpResponse.json({
          items: [invitation({ status: revoked ? 'revoked' : 'pending' })],
          total: 1,
          page: 1,
          page_size: 20,
        })
      }),
      http.post('/api/v1/admin/invitations/inv-1/resend', () => HttpResponse.json(invitation())),
      http.post('/api/v1/admin/invitations/inv-1/revoke', () => {
        revoked = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { user } = renderAdmin('/admin/invitations', '/admin/invitations', <InvitationsPage />)
    expect(await within(await screen.findByRole('table')).findByText('En attente')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Statut'), 'pending')
    await waitFor(() => expect(statuses).toContain('pending'))

    const actions = 'Actions pour l’invitation de tiana@iolty.mg'
    await user.click(screen.getByRole('button', { name: actions }))
    await user.click(screen.getByRole('menuitem', { name: 'Renvoyer' }))
    expect(await screen.findByText('Invitation renvoyée à tiana@iolty.mg.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: actions }))
    await user.click(screen.getByRole('menuitem', { name: 'Révoquer' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Révoquer' }))
    expect(await screen.findByText('Invitation révoquée.')).toBeInTheDocument()
    expect(await within(screen.getByRole('table')).findByText('Révoquée')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: actions })).not.toBeInTheDocument()
  })
})

describe('Fiche utilisateur — actions d’administration', () => {
  function setup(detail = userDetail()) {
    const calls: { method: string; path: string; body: unknown }[] = []
    let current = detail
    const record = async (request: Request) => {
      const text = await request.text()
      calls.push({
        method: request.method,
        path: new URL(request.url).pathname,
        body: text ? JSON.parse(text) : null,
      })
    }
    server.use(
      http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(current)),
      http.patch('/api/v1/admin/users/u-eng', async ({ request }) => {
        await record(request)
        current = { ...current, first_name: 'Falimanana' }
        return HttpResponse.json(current)
      }),
      http.post('/api/v1/admin/users/u-eng/:action', async ({ request, params }) => {
        await record(request)
        if (params.action === 'revoke-sessions') {
          current = { ...current, sessions: [] }
          return new HttpResponse(null, { status: 204 })
        }
        if (params.action === 'activate') current = { ...current, status: 'active' }
        if (params.action === 'deactivate') current = { ...current, status: 'deactivated' }
        if (params.action === 'mfa-recovery') current = { ...current, mfa_enabled: false, sessions: [] }
        return HttpResponse.json(current)
      }),
      http.delete('/api/v1/admin/users/u-eng/sessions/s1', async ({ request }) => {
        await record(request)
        current = { ...current, sessions: [] }
        return new HttpResponse(null, { status: 204 })
      }),
    )
    return {
      calls,
      ...renderAdmin('/admin/utilisateurs/u-eng', '/admin/utilisateurs/:id', <UserDetailPage />),
    }
  }

  const openAction = async (user: ReturnType<typeof setup>['user'], label: string) => {
    await user.click(await screen.findByRole('button', { name: 'Actions sur le compte' }))
    await user.click(screen.getByRole('menuitem', { name: label }))
    return screen.getByRole('dialog')
  }

  it('modifie le compte et révoque une session', async () => {
    const { user, calls } = setup()
    const dialog = await openAction(user, 'Modifier')
    const first = within(dialog).getByLabelText('Prénom')
    await user.clear(first)
    await user.type(first, 'Falimanana')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Compte modifié.')).toBeInTheDocument()
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { first_name: 'Falimanana' } })

    await user.click(screen.getByRole('button', { name: 'Révoquer' }))
    expect(await screen.findByText('Session révoquée.')).toBeInTheDocument()
    expect(await screen.findByText('Aucune session active.')).toBeInTheDocument()
  })

  it('révoque toutes les sessions', async () => {
    const { user, calls } = setup()
    const dialog = await openAction(user, 'Révoquer toutes les sessions')
    await user.click(within(dialog).getByRole('button', { name: 'Révoquer' }))
    expect(await screen.findByText('Sessions révoquées.')).toBeInTheDocument()
    expect(calls.map((c) => c.path)).toEqual(['/api/v1/admin/users/u-eng/revoke-sessions'])
  })

  it('réinitialise la MFA avec motif et mot de passe', async () => {
    const { user, calls } = setup()
    const dialog = await openAction(user, 'Réinitialiser la MFA')
    await user.click(within(dialog).getByRole('button', { name: 'Réinitialiser' }))
    expect(calls).toHaveLength(0)
    await user.type(
      within(dialog).getByLabelText('Motif et vérification effectuée'),
      'Téléphone perdu, identité vérifiée par appel',
    )
    await user.type(within(dialog).getByLabelText('Votre mot de passe'), 'Construire-2026')
    await user.click(within(dialog).getByRole('button', { name: 'Réinitialiser' }))
    expect(await screen.findByText('Double authentification réinitialisée.')).toBeInTheDocument()
    expect(calls[0]?.body).toEqual({
      reason: 'Téléphone perdu, identité vérifiée par appel',
      password: 'Construire-2026',
    })
  })

  it('réactive un compte suspendu puis le désactive', async () => {
    const { user, calls } = setup(userDetail({ status: 'suspended' }))
    let dialog = await openAction(user, 'Activer le compte')
    await user.click(within(dialog).getByRole('button', { name: 'Activer' }))
    expect(await screen.findByText('Compte activé.')).toBeInTheDocument()

    dialog = await openAction(user, 'Désactiver définitivement')
    await user.type(within(dialog).getByLabelText('Motif'), 'Départ de l’entreprise')
    await user.click(within(dialog).getByRole('button', { name: 'Désactiver' }))
    expect(await screen.findByText('Compte désactivé.')).toBeInTheDocument()
    expect(calls.map((c) => c.path.split('/').pop())).toEqual(['activate', 'deactivate'])
  })

  it('affiche une erreur de chargement réessayable', async () => {
    server.use(
      http.get('/api/v1/admin/users/u-eng', () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Utilisateur introuvable.' } },
          { status: 404 },
        ),
      ),
    )
    renderAdmin('/admin/utilisateurs/u-eng', '/admin/utilisateurs/:id', <UserDetailPage />)
    expect(await screen.findByText('Utilisateur introuvable.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})

describe('Page d’erreur de route', () => {
  function renderError(loader: () => never) {
    const router = createMemoryRouter(
      [{ path: '/', loader, element: <p>jamais</p>, errorElement: <RouteErrorPage /> }],
      { initialEntries: ['/'] },
    )
    render(<RouterProvider router={router} />)
  }

  it('404 : page introuvable', async () => {
    renderError(() => {
      // Idiome React Router : un loader signale une 404 en levant une Response.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw new Response('', { status: 404 })
    })
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
  })

  it('erreur inattendue : aucun détail technique', async () => {
    renderError(() => {
      throw new Error('stack interne secrète')
    })
    expect(await screen.findByRole('heading', { name: 'Une erreur est survenue' })).toBeInTheDocument()
    expect(screen.queryByText(/stack interne/)).not.toBeInTheDocument()
  })
})
