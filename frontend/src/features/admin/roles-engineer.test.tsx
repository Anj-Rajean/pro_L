import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { Role } from '@/lib/types'
import { RequireAuth } from '@/routes/guards'
import { renderAdmin } from '@/test/admin'
import { profile, roles } from '@/test/fixtures'
import { authenticated, renderRoutes, sessionUser, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { EngineerProfilePage } from '../account/EngineerProfilePage'
import { RolesPage } from './RolesPage'

describe('Rôles', () => {
  const custom: Role = {
    id: 'r-chef',
    code: 'CHEF_CHANTIER',
    name: 'Chef de chantier',
    description: 'Suivi des travaux',
    kind: 'ENGINEER',
    is_system: false,
    mfa_required: true,
    user_count: 0,
    permissions: [],
  }

  it('crée, modifie puis supprime un rôle personnalisé', async () => {
    let list = [...roles]
    const bodies: unknown[] = []
    const handlers = [
      http.get('/api/v1/admin/roles', () => HttpResponse.json(list)),
      http.post('/api/v1/admin/roles', async ({ request }) => {
        bodies.push(await request.json())
        list = [...list, custom]
        return HttpResponse.json(custom, { status: 201 })
      }),
      http.patch('/api/v1/admin/roles/r-chef', async ({ request }) => {
        bodies.push(await request.json())
        list = list.map((r) => (r.id === 'r-chef' ? { ...r, name: 'Conducteur de travaux' } : r))
        return HttpResponse.json({ ...custom, name: 'Conducteur de travaux' })
      }),
      http.delete('/api/v1/admin/roles/r-chef', () => {
        list = list.filter((r) => r.id !== 'r-chef')
        return new HttpResponse(null, { status: 204 })
      }),
    ]
    const { user } = renderAdmin('/admin/roles', '/admin/roles', <RolesPage />, undefined, handlers)
    await user.click(await screen.findByRole('button', { name: 'Nouveau rôle' }))
    let dialog = screen.getByRole('dialog', { name: 'Nouveau rôle' })
    await user.type(within(dialog).getByLabelText('Code'), 'CHEF_CHANTIER')
    await user.type(within(dialog).getByLabelText('Nom'), 'Chef de chantier')
    await user.type(within(dialog).getByLabelText('Description'), 'Suivi des travaux')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(
      await screen.findByText('Rôle créé. Attribuez-lui maintenant des permissions.'),
    ).toBeInTheDocument()
    expect(bodies[0]).toMatchObject({ code: 'CHEF_CHANTIER', name: 'Chef de chantier', kind: 'ENGINEER' })

    // Les rôles système ne sont pas supprimables.
    expect(screen.queryByRole('button', { name: 'Supprimer le rôle Administrateur' })).not.toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Modifier le rôle Chef de chantier' }))
    dialog = screen.getByRole('dialog', { name: 'Modifier « Chef de chantier »' })
    const name = within(dialog).getByLabelText('Nom')
    await user.clear(name)
    await user.type(name, 'Conducteur de travaux')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Rôle modifié.')).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Supprimer le rôle Conducteur de travaux' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Supprimer' }))
    expect(await screen.findByText('Rôle supprimé.')).toBeInTheDocument()
  })

  it('un rôle attribué ne peut pas être supprimé', async () => {
    renderAdmin('/admin/roles', '/admin/roles', <RolesPage />, undefined, [
      http.get('/api/v1/admin/roles', () => HttpResponse.json([...roles, { ...custom, user_count: 2 }])),
    ])
    expect(await screen.findByRole('button', { name: 'Supprimer le rôle Chef de chantier' })).toBeDisabled()
  })
})

describe('Profil professionnel', () => {
  const engineer = profile({
    role: { id: 'r-eng', code: 'ENGINEER', name: 'Ingénieur', kind: 'ENGINEER' },
    client_profile: null,
    engineer_profile: {
      specialization: 'Structure',
      qualification: null,
      years_experience: 8,
      registration_number: null,
      professional_address: null,
      bio: null,
      availability: 'available',
      availability_note: null,
    },
  })

  function renderEngineer(data = engineer) {
    setCsrfCookie()
    server.use(
      http.post('/api/v1/auth/refresh', () =>
        HttpResponse.json(authenticated(sessionUser({ role_kind: 'ENGINEER', role_code: 'ENGINEER' }))),
      ),
      http.get('/api/v1/users/me', () => HttpResponse.json(data)),
    )
    return renderRoutes(
      [
        {
          element: <RequireAuth />,
          children: [{ path: '/compte/profil-professionnel', element: <EngineerProfilePage /> }],
        },
      ],
      '/compte/profil-professionnel',
    )
  }

  it('reporte l’erreur serveur sur le bon champ, annule puis enregistre', async () => {
    let attempts = 0
    let body: unknown = null
    server.use(
      http.patch('/api/v1/users/me', async ({ request }) => {
        attempts++
        body = await request.json()
        if (attempts === 1)
          return HttpResponse.json(
            {
              error: {
                code: 'validation_error',
                message: 'Données invalides.',
                fields: [{ field: 'engineer_profile.years_experience', message: '60 ans maximum.' }],
              },
            },
            { status: 422 },
          )
        return HttpResponse.json(engineer)
      }),
    )
    const { user } = renderEngineer()
    const years = await screen.findByLabelText('Années d’expérience')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Statut'), 'busy')
    await user.clear(years)
    await user.type(years, '12')
    await user.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(years).toHaveValue(8)
    expect(screen.getByLabelText('Statut')).toHaveValue('available')

    await user.clear(years)
    await user.type(years, '12')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('60 ans maximum.')).toBeInTheDocument()
    expect(years).toHaveAttribute('aria-invalid', 'true')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Profil professionnel enregistré.')).toBeInTheDocument()
    expect(body).toMatchObject({
      engineer_profile: { years_experience: 12, specialization: 'Structure', bio: null },
    })
  })

  it('réservé aux ingénieurs', async () => {
    renderEngineer(profile())
    expect(await screen.findByText('Ce profil est réservé aux ingénieurs.')).toBeInTheDocument()
  })
})
