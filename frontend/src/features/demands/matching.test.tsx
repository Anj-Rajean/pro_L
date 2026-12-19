import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { clientUser, engineerUser, renderAs } from '@/test/business'

import { MatchingSection } from './MatchingSection'
import type { Invitation } from './matchingTypes'
import { OpportunitiesPage } from './OpportunitiesPage'

const engineer = {
  id: 'engineer-1',
  name: 'Hery Rabe',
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
}
const proposal: Invitation = {
  id: 'inv-1',
  request_id: 'dem-1',
  engineer_id: engineer.id,
  title: 'Maison familiale',
  city: 'Ivato',
  status: 'pending',
  expires_at: '2099-01-01T00:00:00Z',
}

describe('Mise en relation', () => {
  it('sélectionne provisoirement un candidat et attend sa confirmation', async () => {
    let invitations: Invitation[] = []
    let selected = false
    let body: unknown
    const { user } = renderAs(
      clientUser(),
      '/demandes/dem-1',
      '/demandes/:id',
      <MatchingSection requestId="dem-1" mode="open" />,
      [
        http.get('/api/v1/demands/dem-1/invitations', () => HttpResponse.json(invitations)),
        http.get('/api/v1/demands/dem-1/applications', () =>
          HttpResponse.json([
            {
              id: 'app-1',
              engineer,
              message: 'Je suis disponible pour étudier ce projet.',
              status: selected ? 'selected' : 'pending',
            },
          ]),
        ),
        http.post('/api/v1/demands/dem-1/invitations', async ({ request }) => {
          body = await request.json()
          selected = true
          invitations = [proposal]
          return HttpResponse.json(proposal)
        }),
      ],
    )
    expect(await screen.findByText('Hery Rabe · Vérifié')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sélectionner et inviter' }))
    expect(await screen.findByText(/Une invitation attend la réponse/)).toBeInTheDocument()
    expect(body).toEqual({ engineer_id: engineer.id })
    expect(screen.getByText('Sélection provisoire')).toBeInTheDocument()
    expect(screen.queryByText('Prise en charge confirmée')).not.toBeInTheDocument()
  })

  it('la confirmation de l’ingénieur ouvre le dossier après la réponse du serveur', async () => {
    let status = 'pending'
    let decision: unknown
    const { user } = renderAs(engineerUser(), '/opportunites', '/opportunites', <OpportunitiesPage />, [
      http.get('/api/v1/matching/invitations', () => HttpResponse.json([{ ...proposal, status }])),
      http.get('/api/v1/matching/opportunities', () => HttpResponse.json([])),
      http.post('/api/v1/matching/invitations/inv-1/respond', async ({ request }) => {
        decision = await request.json()
        status = 'accepted'
        return HttpResponse.json({ ...proposal, status })
      }),
    ])
    expect(await screen.findByRole('button', { name: 'Accepter la prise en charge' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Consulter le dossier' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accepter la prise en charge' }))
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Consulter le dossier' })).toHaveAttribute(
        'href',
        '/demandes/dem-1',
      ),
    )
    expect(decision).toEqual({ decision: 'accept' })
  })
})
