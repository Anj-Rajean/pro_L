import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'

import { ENGINEER_ID, engineerUser, renderAs } from '@/test/business'

import { EngineerPicker } from './EngineerPicker'
import type { Invitation } from './matchingTypes'
import { OpportunitiesPage } from './OpportunitiesPage'

const features = {
  surface: 120,
  levels: 1,
  rooms: 5,
  region: 'Analamanga',
  house_model: 'Compacte',
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  land_area: 315,
  desired_start: '2027-03-01',
}
const announcement = (n: number) => ({
  id: `dem-${n}`,
  reference: `DEM-${n}`,
  title: `Maison ${n}`,
  city: 'Ivato',
  ...features,
  created_at: '2026-12-23T08:00:00Z',
  favorite: false,
  application_status: null,
  application_id: null,
})
const invitation = (id: string, status: Invitation['status']): Invitation => ({
  features,
  id,
  request_id: `req-${id}`,
  engineer_id: ENGINEER_ID,
  title: `Villa ${id}`,
  city: 'Ivato',
  status,
  expires_at: '2099-01-01T00:00:00Z',
})

it('parcourt les pages, cherche, enregistre et signale une annonce', async () => {
  const queries: string[] = []
  const calls: unknown[] = []
  const { user, router } = renderAs(engineerUser(), '/opportunites', '/opportunites', <OpportunitiesPage />, [
    http.get('/api/v1/matching/invitations', () => HttpResponse.json([])),
    http.get('/api/v1/matching/opportunities', ({ request }) => {
      const params = new URL(request.url).searchParams
      queries.push(`${params.get('page') ?? ''}:${params.get('q') ?? ''}`)
      if (params.get('q')) return HttpResponse.json([])
      return HttpResponse.json(
        params.get('page') === '2'
          ? [announcement(99)]
          : Array.from({ length: 20 }, (_, n) => announcement(n + 1)),
      )
    }),
    http.put('/api/v1/matching/opportunities/dem-1/favorite', () => {
      calls.push('favori')
      return new HttpResponse(null, { status: 204 })
    }),
    http.post('/api/v1/matching/opportunities/dem-1/report', async ({ request }) => {
      calls.push(await request.json())
      return new HttpResponse(null, { status: 204 })
    }),
  ])
  const [bookmark] = await screen.findAllByRole('button', { name: 'Enregistrer' })
  if (!bookmark) throw new Error('signet absent')
  await user.click(bookmark)
  await waitFor(() => expect(calls).toEqual(['favori']))
  await user.click(screen.getByRole('button', { name: 'Maison 1' }))
  await user.click(screen.getByRole('button', { name: 'Signaler l’annonce' }))
  const send = screen.getByRole('button', { name: 'Transmettre le signalement' })
  expect(send).toBeDisabled()
  await user.type(screen.getByLabelText('Motif du signalement'), 'Numéro de téléphone visible')
  await user.click(send)
  expect(await screen.findByText('Signalement transmis à la modération.')).toBeVisible()
  expect(calls[1]).toEqual({ message: 'Numéro de téléphone visible' })

  await user.click(screen.getByRole('button', { name: 'Suivant' }))
  expect(await screen.findByRole('button', { name: 'Maison 99' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Suivant' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Précédent' }))
  expect(await screen.findByRole('button', { name: 'Maison 1' })).toBeVisible()
  await user.type(screen.getByRole('searchbox'), 'zzz')
  expect(await screen.findByText('Aucun titre ne correspond.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }))
  expect(router.state.location.search).toBe('')
  expect(queries).toContain('1:zzz')
})

it('échange avec le client avant de refuser, et retrouve les invitations passées', async () => {
  let rows = [
    invitation('a', 'pending'),
    invitation('b', 'declined'),
    invitation('c', 'expired'),
    invitation('d', 'declined'),
  ]
  const messages = [{ id: 'm-1', author_id: 'u-client', body: 'Bonjour', created_at: '2026-12-23T08:00:00Z' }]
  let decision: unknown
  const { user } = renderAs(engineerUser(), '/opportunites', '/opportunites', <OpportunitiesPage />, [
    http.get('/api/v1/matching/invitations', () => HttpResponse.json(rows)),
    http.get('/api/v1/matching/opportunities', () => HttpResponse.json([])),
    http.get('/api/v1/matching/discussions/:request/:engineer', () => HttpResponse.json(messages)),
    http.post('/api/v1/matching/discussions/:request/:engineer', async ({ request }) => {
      const { message } = (await request.json()) as { message: string }
      messages.push({ id: 'm-2', author_id: ENGINEER_ID, body: message, created_at: '2026-12-23T09:00:00Z' })
      return HttpResponse.json(messages[1], { status: 201 })
    }),
    http.post('/api/v1/matching/invitations/a/respond', async ({ request }) => {
      decision = await request.json()
      rows = rows.map((r) => (r.id === 'a' ? { ...r, status: 'declined' as const } : r))
      return HttpResponse.json(rows[0])
    }),
  ])
  await user.click(await screen.findByRole('button', { name: 'Échanger des précisions' }))
  expect(await screen.findByText('Votre interlocuteur :', { exact: false })).toBeVisible()
  await user.type(screen.getByLabelText('Votre message'), 'Le terrain est-il déjà borné ?')
  await user.click(screen.getByRole('button', { name: 'Envoyer le message' }))
  expect(await screen.findByText('Vous :', { exact: false })).toBeVisible()
  expect(screen.getByLabelText('Votre message')).toHaveValue('')

  const history = within(screen.getByRole('region', { name: 'Invitations passées' }))
  expect(history.queryByText(/Villa d/)).toBeNull()
  await user.click(history.getByRole('button'))
  expect(history.getByText(/Villa d/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Refuser' }))
  await waitFor(() => expect(decision).toEqual({ decision: 'decline' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Invitations reçues' })).toBeNull())
})

it('cherche un ingénieur dans l’annuaire et le choisit', async () => {
  const engineer = (n: number) => ({
    id: `e-${n}`,
    name: `Ingénieur ${n}`,
    specialization: 'Structure',
    qualification: 'Génie civil',
    years_experience: 8,
    region: 'Analamanga',
    availability: 'available',
    bio: null,
    verified: true,
    open_requests: 1,
    capacity: 5,
    score: null,
    criteria: {},
    missing: [],
  })
  let chosen = ''
  const { user } = renderAs(
    engineerUser(),
    '/annuaire',
    '/annuaire',
    <EngineerPicker onSelect={(id) => (chosen = id)} />,
    [
      http.get('/api/v1/matching/engineers', ({ request }) => {
        const params = new URL(request.url).searchParams
        if (params.get('q') === 'x' || params.get('region') === 'y') return HttpResponse.json([])
        return HttpResponse.json(
          params.get('page') === '2' ? [engineer(21)] : Array.from({ length: 20 }, (_, n) => engineer(n + 1)),
        )
      }),
    ],
  )
  await user.click(await screen.findByRole('button', { name: 'Suivant' }))
  await user.click(await screen.findByRole('button', { name: 'Choisir cet ingénieur' }))
  expect(chosen).toBe('e-21')
  await user.click(screen.getByRole('button', { name: 'Précédent' }))
  expect(await screen.findAllByRole('button', { name: 'Choisir cet ingénieur' })).toHaveLength(20)
  await user.type(screen.getByLabelText('Nom ou spécialité'), 'x')
  expect(await screen.findByText('Aucun profil ne correspond à votre recherche')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
  await user.type(screen.getByLabelText('Région d’intervention'), 'y')
  expect(await screen.findByText('Aucun profil ne correspond à votre recherche')).toBeVisible()
})
