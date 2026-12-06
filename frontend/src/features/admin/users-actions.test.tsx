import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { ADMIN_PERMS, renderAdmin } from '@/test/admin'
import { userDetail } from '@/test/fixtures'

import { InvitationsPage } from './InvitationsPage'
import { UserDetailPage } from './UserDetailPage'
import { UsersPage } from './UsersPage'

const list = () =>
  http.get('/api/v1/admin/users', () =>
    HttpResponse.json({ items: [userDetail()], total: 1, page: 1, page_size: 20 }),
  )

describe('Gestion des utilisateurs : tableau', () => {
  it('colonnes Nom, E-mail, Rôle, Statut, Actions', async () => {
    renderAdmin('/admin/utilisateurs', '/admin/utilisateurs', <UsersPage />, undefined, [list()])
    expect(await screen.findByRole('link', { name: 'Faly Andrianina' })).toBeInTheDocument()
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent.trim())
    expect(headers).toEqual(['Nom', 'E-mail', 'Rôle', 'Statut', 'Actions'])
    expect(screen.getByRole('cell', { name: 'faly@iolty.mg' })).toBeInTheDocument()
  })

  it('invite un ingénieur et propose les actions de chaque ligne', async () => {
    const perms = [...ADMIN_PERMS, 'audit.read']
    const { user } = renderAdmin('/admin/utilisateurs', '/admin/utilisateurs', <UsersPage />, perms, [list()])
    expect(await screen.findByRole('link', { name: 'Inviter un ingénieur' })).toHaveAttribute(
      'href',
      '/admin/invitations?nouvelle=1&role=ENGINEER',
    )
    await user.click(await screen.findByRole('button', { name: 'Actions pour Faly Andrianina' }))
    const menu = screen.getByRole('menu', { name: 'Actions pour Faly Andrianina' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Voir la fiche', 'Changer le rôle', 'Suspendre', 'Historique d’audit'])
  })

  it('sans audit.read, pas d’historique d’audit', async () => {
    const { user } = renderAdmin('/admin/utilisateurs', '/admin/utilisateurs', <UsersPage />, undefined, [
      list(),
    ])
    await user.click(await screen.findByRole('button', { name: 'Actions pour Faly Andrianina' }))
    expect(screen.queryByRole('menuitem', { name: 'Historique d’audit' })).not.toBeInTheDocument()
  })
})

describe('Gestion des utilisateurs : liens directs', () => {
  it('la fiche ouvre directement l’action demandée', async () => {
    renderAdmin(
      '/admin/utilisateurs/u-eng?action=suspend',
      '/admin/utilisateurs/:id',
      <UserDetailPage />,
      undefined,
      [http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(userDetail()))],
    )
    expect(await screen.findByRole('dialog', { name: 'Suspendre le compte' })).toBeInTheDocument()
  })

  it('le refus du serveur (affectations en cours) est affiché', async () => {
    const message =
      'Impossible : cet ingénieur a des affectations en cours (1 demande). Réaffectez-les d’abord.'
    const { user } = renderAdmin(
      '/admin/utilisateurs/u-eng?action=suspend',
      '/admin/utilisateurs/:id',
      <UserDetailPage />,
      undefined,
      [
        http.get('/api/v1/admin/users/u-eng', () => HttpResponse.json(userDetail())),
        http.post('/api/v1/admin/users/u-eng/suspend', () =>
          HttpResponse.json({ error: { code: 'engineer_has_assignments', message } }, { status: 409 }),
        ),
      ],
    )
    const dialog = await screen.findByRole('dialog', { name: 'Suspendre le compte' })
    await user.type(within(dialog).getByLabelText('Motif'), 'Départ')
    await user.click(within(dialog).getByRole('button', { name: 'Suspendre' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
  })

  it('l’invitation d’un ingénieur présélectionne le rôle', async () => {
    renderAdmin(
      '/admin/invitations?nouvelle=1&role=ENGINEER',
      '/admin/invitations',
      <InvitationsPage />,
      undefined,
      [
        http.get('/api/v1/admin/invitations', () =>
          HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20 }),
        ),
      ],
    )
    const dialog = await screen.findByRole('dialog')
    expect(
      await within(dialog).findByRole('option', { name: 'Ingénieur', selected: true }),
    ).toBeInTheDocument()
  })
})
