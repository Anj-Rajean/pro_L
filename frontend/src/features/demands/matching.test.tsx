import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { clientUser, engineerUser, renderAs, demand, simulation } from '@/test/business'

import { EngineerDirectoryPage } from './EngineerDirectory'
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
const projectFeatures = {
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
const proposal: Invitation = {
  features: projectFeatures,
  id: 'inv-1',
  request_id: 'dem-1',
  engineer_id: engineer.id,
  title: 'Maison familiale',
  city: 'Ivato',
  status: 'pending',
  expires_at: '2099-01-01T00:00:00Z',
}

describe('Mise en relation', () => {
  it('recherche, trie, filtre et sélectionne le destinataire sans quitter la page', async () => {
    const other = {
      ...engineer,
      id: 'engineer-2',
      name: 'Soa Ravo',
      region: 'Boeny',
      specialization: 'Électricité',
      years_experience: 12,
      open_requests: 4,
    }
    const { user, router } = renderAs(clientUser(), '/ingenieurs', '/ingenieurs', <EngineerDirectoryPage />, [
      http.get('/api/v1/matching/engineers', () => HttpResponse.json([engineer, other])),
    ])
    expect(await screen.findByRole('link', { name: /Hery Rabe/ })).toBeInTheDocument()
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Suivant' })).toBeNull()
    await user.selectOptions(screen.getByLabelText('Trier par'), 'experience')
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Soa Ravo')
    await user.click(screen.getByRole('link', { name: /Hery Rabe/ }))
    expect(await screen.findByRole('heading', { name: /Hery Rabe/ })).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20')
    expect(screen.queryByRole('searchbox')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Retour à la liste' }))
    await user.click(await screen.findByRole('button', { name: 'Filtres' }))
    await user.selectOptions(screen.getByLabelText('Région d’intervention'), 'Boeny')
    expect(screen.getByText('1 résultat')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Spécialité'), 'Structure')
    expect(await screen.findByText(/Aucun profil ne correspond/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    await user.type(screen.getByLabelText('Nom ou spécialité'), 'electri')
    await user.click(screen.getByRole('link', { name: /Soa Ravo/ }))
    await user.click(await screen.findByRole('tab', { name: 'Réalisations' }))
    expect(screen.getByText(/Aucune réalisation publiée/)).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Qualifications' }))
    expect(screen.getByText(/ne certifie pas/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Présenter mon projet' })).toHaveAttribute(
      'href',
      '/demandes/nouvelle?engineer=engineer-2',
    )
    expect(router.state.location.pathname).toBe('/ingenieurs')
  })

  it('compte et trie les profils au-delà de la première page', async () => {
    const first = Array.from({ length: 20 }, (_, i) => ({ ...engineer, id: String(i) }))
    renderAs(clientUser(), '/ingenieurs', '/ingenieurs', <EngineerDirectoryPage />, [
      http.get('/api/v1/matching/engineers', ({ request }) =>
        HttpResponse.json(
          new URL(request.url).searchParams.get('page') === '1'
            ? first
            : [{ ...engineer, name: 'Soa Rabe', open_requests: 0 }],
        ),
      ),
    ])
    expect(await screen.findByText('21 résultats')).toBeInTheDocument()
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Soa Rabe')
  })

  it('respecte le statut réel et la saturation même avec une capacité positive', async () => {
    renderAs(clientUser(), '/ingenieurs', '/ingenieurs', <EngineerDirectoryPage />, [
      http.get('/api/v1/matching/engineers', () =>
        HttpResponse.json([
          { ...engineer, availability: 'busy' },
          { ...engineer, id: 'unverified', verified: false },
          { ...engineer, id: 'full', name: 'Tiana', open_requests: 5 },
        ]),
      ),
    ])
    expect(await screen.findByText('Aucun ingénieur disponible pour le moment')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('article')).toBeNull()
  })

  it('ne présente pas un autre ingénieur si le lien du profil est périmé', async () => {
    renderAs(clientUser(), '/ingenieurs?profil=expired', '/ingenieurs', <EngineerDirectoryPage />, [
      http.get('/api/v1/matching/engineers', () => HttpResponse.json([engineer])),
    ])
    expect(await screen.findByText('Ce profil n’est plus disponible')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Présenter mon projet' })).toBeNull()
  })

  it('reprend une simulation, convertit la surface et invite le profil affiché', async () => {
    let body: unknown
    let attempts = 0
    const { user, router } = renderAs(clientUser(), '/ingenieurs', '/ingenieurs', <EngineerDirectoryPage />, [
      http.get('/api/v1/matching/engineers', () => HttpResponse.json([engineer])),
      http.get('/api/v1/simulations', () =>
        HttpResponse.json([simulation({ surface: 140, levels: 2, house_model: 'Imerina' })]),
      ),
      http.post('/api/v1/demands', async ({ request }) => {
        body = await request.json()
        if (++attempts === 1)
          return HttpResponse.json(
            {
              error: { code: 'too_many_requests', message: '10 demandes en cours au maximum.', fields: [] },
            },
            { status: 409 },
          )
        return HttpResponse.json(demand(), { status: 201 })
      }),
    ])
    await user.click(await screen.findByRole('link', { name: /Hery Rabe/ }))
    await user.click(await screen.findByRole('link', { name: 'Présenter mon projet' }))
    await user.selectOptions(await screen.findByLabelText('Reprendre une simulation'), 'sim-1')
    expect(screen.getByLabelText('Titre')).toHaveValue('Maison familiale')
    expect(screen.getByLabelText(/Budget envisagé/)).toHaveValue(null)
    await user.click(screen.getByRole('button', { name: /Reprendre l’estimation/ }))
    expect(screen.getByLabelText(/Surface habitable par niveau/)).toHaveValue(70)
    expect(screen.getByLabelText('Chambres par niveau')).toHaveValue(2)
    expect(screen.getByText('2 chambres × 2 niveaux = 4 chambres')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Nombre de niveaux'), '3')
    expect(screen.getByText('2 chambres × 3 niveaux = 6 chambres')).toBeVisible()
    expect(screen.getByLabelText(/Surface habitable par niveau/)).toHaveValue(70)
    await user.type(screen.getByLabelText('Description'), 'Maison familiale avec terrasse.')
    await user.type(screen.getByLabelText('Adresse du terrain'), 'Lot 12')
    await user.selectOptions(screen.getByLabelText('Ville'), 'Ivato')
    await user.click(screen.getByRole('button', { name: 'Soumettre la demande' }))
    expect(await screen.findByText('10 demandes en cours au maximum.')).toBeInTheDocument()
    expect(screen.getByLabelText('Ville')).toHaveValue('Ivato')
    await user.click(screen.getByRole('button', { name: 'Soumettre la demande' }))
    expect(await screen.findByText(/a été transmise à Hery Rabe/)).toBeInTheDocument()
    expect(body).toMatchObject({
      matching_mode: 'direct',
      selected_engineer_id: engineer.id,
      simulation_id: 'sim-1',
      surface: 210,
      rooms: 8,
      levels: 3,
      budget: 108000000,
    })
    expect(router.state.location.pathname).toBe('/ingenieurs')
  })

  it('affiche la publication, permet d’annuler un changement et de relever les candidatures', async () => {
    let received = false
    const { user } = renderAs(
      clientUser(),
      '/demandes/dem-1',
      '/demandes/:id',
      <MatchingSection requestId="dem-1" mode="open" publicationStatus="published" />,
      [
        http.get('/api/v1/demands/dem-1/invitations', () => HttpResponse.json([])),
        http.get('/api/v1/demands/dem-1/applications', () =>
          HttpResponse.json(
            received ? [{ id: 'app-1', engineer, message: 'Disponible', status: 'pending' }] : [],
          ),
        ),
      ],
    )
    expect(await screen.findByText('Candidatures reçues (0)')).toBeVisible()
    expect(screen.getByText('Annonce publiée')).toBeVisible()
    await user.click(screen.getByRole('button', { name: /Je connais déjà/ }))
    expect(screen.getByText(/Votre annonce sera retirée/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(screen.getByRole('button', { name: /recevoir des candidatures/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    received = true
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    expect(await screen.findByText('Candidatures reçues (1)')).toBeVisible()
    expect(screen.getByText('Hery Rabe · Vérifié')).toBeVisible()
  })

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

  it('conserve le brouillon entre les vues et affiche le statut après envoi', async () => {
    let submitted: unknown
    const message = 'Je suis disponible pour une visite dès lundi.'
    const { user } = renderAs(engineerUser(), '/opportunites', '/opportunites', <OpportunitiesPage />, [
      http.get('/api/v1/matching/invitations', () => HttpResponse.json([])),
      http.get('/api/v1/matching/opportunities', ({ request }) => {
        const view = new URL(request.url).searchParams.get('view')
        return HttpResponse.json(
          view === 'favorites'
            ? []
            : [
                {
                  id: 'dem-1',
                  reference: 'DEM-001',
                  title: 'Maison à Ivato',
                  city: 'Ivato',
                  ...projectFeatures,
                  created_at: '2026-12-23T08:00:00Z',
                  favorite: false,
                  application_status: submitted ? 'pending' : null,
                  application_id: submitted ? 'app-1' : null,
                },
              ],
        )
      }),
      http.post('/api/v1/matching/opportunities/dem-1/apply', async ({ request }) => {
        submitted = await request.json()
        return HttpResponse.json({ id: 'app-1' }, { status: 201 })
      }),
    ])
    // La ligne suffit pour choisir ; le détail et la candidature s'ouvrent sur place.
    const title = await screen.findByRole('button', { name: 'Maison à Ivato' })
    expect(screen.getByText('Ivato, Analamanga · 120 m² · Plain-pied · début mars 2027')).toBeVisible()
    expect(screen.queryByLabelText('Votre candidature')).not.toBeInTheDocument()
    await user.click(title)
    expect(title).toHaveAttribute('aria-expanded', 'true')
    const field = screen.getByLabelText('Votre candidature')
    for (const value of ['Compacte', '315 m²', '5', 'Briques cuites', 'Tôle', 'DEM-001']) {
      expect(screen.getByText(value)).toBeVisible()
    }
    expect(screen.getByRole('button', { name: 'Envoyer ma candidature' })).toBeDisabled()
    await user.type(field, message)
    await user.click(screen.getByRole('link', { name: 'Enregistrées' }))
    expect(await screen.findByText(/Enregistrez une annonce/)).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'Toutes' }))
    expect(await screen.findByLabelText('Votre candidature')).toHaveValue(message)
    await user.click(screen.getByRole('button', { name: 'Envoyer ma candidature' }))
    expect(await screen.findByText('Candidature envoyée')).toBeVisible()
    expect(submitted).toEqual({ message })
    await user.click(screen.getByRole('link', { name: 'Mes candidatures' }))
    expect(await screen.findByRole('button', { name: 'Retirer ma candidature' })).toBeVisible()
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
    expect(screen.getByText('Ivato, Analamanga · 120 m² · Plain-pied · début mars 2027')).toBeVisible()
    expect(screen.getByText('315 m²')).toBeVisible()
    expect(screen.getByText('Briques cuites')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Consulter le dossier' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accepter la prise en charge' }))
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Consulter le dossier' })).toHaveAttribute(
        'href',
        '/demandes/dem-1',
      ),
    )
    expect(screen.getByText('Vous prenez en charge « Maison familiale ».')).toBeVisible()
    expect(decision).toEqual({ decision: 'accept' })
  })
})
