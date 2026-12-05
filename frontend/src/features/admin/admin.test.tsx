import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { RequireAuth } from '@/routes/guards'
import { permissions, roles, userDetail } from '@/test/fixtures'
import { authenticated, renderRoutes, sessionUser, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { InvitationsPage } from './InvitationsPage'
import { PermissionsPage } from './PermissionsPage'
import { UserDetailPage } from './UserDetailPage'
import { UsersPage } from './UsersPage'

const ADMIN_PERMS = [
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

function renderAdmin(path: string, pattern: string, element: React.ReactElement, perms = ADMIN_PERMS) {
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
  return renderRoutes(
    [
      { element: <RequireAuth />, children: [{ path: pattern, element }] },
      { path: '/connexion', element: <h1>Connexion</h1> },
    ],
    path,
  )
}

describe('Liste des utilisateurs', () => {
  it('transmet recherche, filtres et tri à l’API', async () => {
    const seen: URLSearchParams[] = []
    server.use(
      http.get('/api/v1/admin/users', ({ request }) => {
        seen.push(new URL(request.url).searchParams)
        return HttpResponse.json({ items: [userDetail()], total: 1, page: 1, page_size: 20 })
      }),
    )
    const { user } = renderAdmin('/admin/utilisateurs', '/admin/utilisateurs', <UsersPage />)
    expect(await screen.findByRole('link', { name: 'Faly Andrianina' })).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Rechercher' }), 'faly')
    await user.selectOptions(screen.getByLabelText('Statut'), 'active')
    await user.click(screen.getByRole('button', { name: /Création/ }))
    await waitFor(() => {
      const last = seen.at(-1)
      expect(last?.get('q')).toBe('faly')
      expect(last?.get('status')).toBe('active')
      expect(last?.get('sort')).toBe('created_at')
      expect(last?.get('order')).toBe('asc')
    })
  })
})

describe('Fiche utilisateur', () => {
  it('suspend avec un motif obligatoire', async () => {
    let reason: unknown = null
    server.use(
      http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(userDetail())),
      http.post('/api/v1/admin/users/u-eng/suspend', async ({ request }) => {
        reason = ((await request.json()) as { reason: string }).reason
        return HttpResponse.json(userDetail({ status: 'suspended', sessions: [] }))
      }),
    )
    const { user } = renderAdmin('/admin/utilisateurs/u-eng', '/admin/utilisateurs/:id', <UserDetailPage />)
    expect(await screen.findByText('Occupé')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Actions sur le compte' }))
    await user.click(screen.getByRole('menuitem', { name: 'Suspendre' }))
    const dialog = screen.getByRole('dialog', { name: 'Suspendre le compte' })
    await user.click(within(dialog).getByRole('button', { name: 'Suspendre' }))
    expect(await within(dialog).findByText('Précisez le motif (3 caractères minimum).')).toBeInTheDocument()
    expect(reason).toBeNull()
    await user.type(within(dialog).getByLabelText('Motif'), 'Diplôme à vérifier')
    await user.click(within(dialog).getByRole('button', { name: 'Suspendre' }))
    expect(await screen.findByText('Compte suspendu.')).toBeInTheDocument()
    expect(reason).toBe('Diplôme à vérifier')
  })

  it('n’expose pas les actions sensibles sur son propre compte', async () => {
    server.use(
      http.get('/api/v1/admin/users/u-admin', () =>
        HttpResponse.json(
          userDetail({
            id: 'u-admin',
            role: { id: 'r-admin', code: 'ADMIN', name: 'Administrateur', kind: 'ADMIN' },
          }),
        ),
      ),
    )
    const { user } = renderAdmin('/admin/utilisateurs/u-admin', '/admin/utilisateurs/:id', <UserDetailPage />)
    await user.click(await screen.findByRole('button', { name: 'Actions sur le compte' }))
    expect(screen.queryByRole('menuitem', { name: 'Suspendre' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Changer le rôle' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Réinitialiser la MFA' })).not.toBeInTheDocument()
  })

  it('le changement de rôle exige le mot de passe de l’administrateur', async () => {
    let body: unknown = null
    server.use(
      http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(userDetail())),
      http.put('/api/v1/admin/users/u-eng/role', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json(
          userDetail({ role: { id: 'r-client', code: 'CLIENT', name: 'Client', kind: 'CLIENT' } }),
        )
      }),
    )
    const { user } = renderAdmin('/admin/utilisateurs/u-eng', '/admin/utilisateurs/:id', <UserDetailPage />)
    await user.click(await screen.findByRole('button', { name: 'Actions sur le compte' }))
    await user.click(screen.getByRole('menuitem', { name: 'Changer le rôle' }))
    const dialog = screen.getByRole('dialog', { name: 'Changer le rôle' })
    await user.selectOptions(within(dialog).getByLabelText('Nouveau rôle'), 'r-client')
    await user.click(within(dialog).getByRole('button', { name: 'Changer le rôle' }))
    expect(await within(dialog).findByText('Votre mot de passe est obligatoire.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Votre mot de passe'), 'Construire-2026')
    await user.click(within(dialog).getByRole('button', { name: 'Changer le rôle' }))
    expect(await screen.findByText('Rôle modifié.')).toBeInTheDocument()
    expect(body).toEqual({ role_id: 'r-client', password: 'Construire-2026' })
  })
})

describe('Invitations', () => {
  it('ne propose pas le rôle client (les clients s’inscrivent eux-mêmes)', async () => {
    server.use(
      http.get('/api/v1/admin/invitations', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20 }),
      ),
    )
    const { user } = renderAdmin('/admin/invitations', '/admin/invitations', <InvitationsPage />)
    await user.click(await screen.findByRole('button', { name: 'Inviter' }))
    const select = within(screen.getByRole('dialog')).getByLabelText('Rôle')
    const labels = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(labels).toEqual(['Choisir…', 'Ingénieur', 'Administrateur'])
  })
})

describe('Matrice des permissions', () => {
  it('verrouille les permissions vitales du rôle ADMIN et enregistre les changements', async () => {
    let saved: unknown = null
    server.use(
      http.get('/api/v1/admin/permissions', () => HttpResponse.json(permissions)),
      http.put('/api/v1/admin/roles/r-admin/permissions', async ({ request }) => {
        saved = await request.json()
        return HttpResponse.json(roles[2])
      }),
    )
    const { user } = renderAdmin('/admin/permissions?role=r-admin', '/admin/permissions', <PermissionsPage />)
    const usersRead = await screen.findByRole('checkbox', { name: /Consulter les utilisateurs/ })
    expect(usersRead).toBeChecked()
    expect(usersRead).toBeDisabled()
    const audit = screen.getByRole('checkbox', { name: /Consulter le journal/ })
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    await user.click(audit)
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saved).not.toBeNull())
    expect((saved as { permission_codes: string[] }).permission_codes).not.toContain('audit.read')
    expect((saved as { permission_codes: string[] }).permission_codes).toContain('users.read')
  })

  it('lecture seule sans permissions.manage', async () => {
    server.use(http.get('/api/v1/admin/permissions', () => HttpResponse.json(permissions)))
    renderAdmin('/admin/permissions?role=r-client', '/admin/permissions', <PermissionsPage />, ['roles.read'])
    expect(await screen.findByText(/Lecture seule/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled()
  })
})
