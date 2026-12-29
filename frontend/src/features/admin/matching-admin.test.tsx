import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'

import { adminUser, renderAs } from '@/test/business'

import { MatchingAdminPage } from './MatchingAdminPage'

const settings = {
  invitation_hours: 72,
  automatic_publication: false,
  proximity: 0.2,
  experience: 0.2,
  availability: 0.2,
  compatibility: 0.2,
  ratings: 0.1,
  workload: 0.1,
}
const row = (id: string, publication_status: string, matching_mode = 'open') => ({
  id,
  reference: `DEM-${id}`,
  title: `Maison ${id}`,
  matching_mode,
  publication_status,
  status: 'soumise',
})

function open() {
  const calls: string[] = []
  let saved: Record<string, unknown> = {}
  const page = renderAs(adminUser(), '/admin', '/admin', <MatchingAdminPage />, [
    http.get('/api/v1/admin/matching/settings', () => HttpResponse.json(settings)),
    http.put('/api/v1/admin/matching/settings', async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(saved)
    }),
    http.get('/api/v1/admin/matching/statistics', () =>
      HttpResponse.json({
        total: 12,
        by_mode: { direct: 5, open: 4 },
        assignment_rate: 0.5,
        invitation_acceptance_rate: 0.25,
      }),
    ),
    http.get('/api/v1/admin/matching/reports', () =>
      HttpResponse.json([{ id: 'r-1', request_id: 'b', reason: 'Coordonnées dans le texte' }]),
    ),
    http.get('/api/v1/admin/matching/scenarios', () => HttpResponse.json([])),
    http.get('/api/v1/demands', () =>
      HttpResponse.json([
        row('a', 'review'),
        row('b', 'published'),
        row('c', 'rejected'),
        row('d', 'paused'),
        row('e', 'draft', 'direct'),
      ]),
    ),
    http.post('/api/v1/demands/:id/moderation/:decision', ({ params }) => {
      calls.push(`${String(params.id)}:${String(params.decision)}`)
      return HttpResponse.json({})
    }),
  ])
  return { ...page, calls, saved: () => saved }
}

it('montre l’activité et modère les annonces', async () => {
  const { user, calls } = open()
  expect(await screen.findByText(/12 demandes · prise en charge : 50.0 %/)).toBeVisible()
  expect(screen.getByText(/Choix direct : 5 · Candidatures : 4 · Recherche assistée : 0/)).toBeVisible()
  const waiting = (await screen.findByText('DEM-a · Maison a')).closest('div')
  if (!waiting) throw new Error('annonce absente')
  expect(within(waiting).getByText('En attente de modération')).toBeVisible()
  expect(screen.getByText('Publiée')).toBeVisible()
  expect(screen.getByText('Retirée')).toBeVisible()
  expect(screen.queryByText('DEM-e · Maison e')).toBeNull()
  await user.click(within(waiting).getByRole('button', { name: 'Publier' }))
  await waitFor(() => expect(calls).toEqual(['a:publish']))
  await user.click(within(waiting).getByRole('button', { name: 'Retirer l’annonce' }))
  await waitFor(() => expect(calls).toHaveLength(2))
  await user.click(screen.getByRole('button', { name: 'Retirer l’annonce signalée' }))
  await waitFor(() => expect(calls).toEqual(['a:publish', 'a:reject', 'b:reject']))
})

it('enregistre les pondérations modifiées', async () => {
  const { user, saved } = open()
  fireEvent.change(await screen.findByLabelText(/Validité des invitations/), { target: { value: '48' } })
  await user.click(screen.getByLabelText(/Publier automatiquement/))
  fireEvent.change(screen.getByLabelText(/^Proximité/), { target: { value: '0.3' } })
  fireEvent.change(screen.getByLabelText(/^Expérience/), { target: { value: '0.1' } })
  await user.click(screen.getByRole('button', { name: 'Enregistrer la configuration' }))
  await waitFor(() =>
    expect(saved()).toEqual({
      ...settings,
      invitation_hours: 48,
      automatic_publication: true,
      proximity: 0.3,
      experience: 0.1,
    }),
  )
})
