import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { clientUser, engineerUser, estimate, renderAs, simulation } from '@/test/business'
import { authenticated, renderPage, renderRoutes, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'
import type { SessionUser } from '@/lib/types'

import { CompareSimulationsPage } from './CompareSimulationsPage'
import { MySimulationsPage } from './MySimulationsPage'
import { SimulationLayout } from './SimulationLayout'
import { SimulationDetailPage } from './SimulationDetailPage'
import { SimulationPage } from './SimulationPage'

describe('Simulation publique', () => {
  it('affiche l’estimation sans compte et sans jeton', async () => {
    let body: Record<string, unknown> = {}
    let authorization: string | null = 'non lu'
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        authorization = request.headers.get('Authorization')
        return HttpResponse.json(estimate({ warnings: ['Vérifiez la surface.'] }))
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.clear(screen.getByLabelText(/Surface habitable/))
    await user.type(screen.getByLabelText(/Surface habitable/), '120')
    await user.selectOptions(screen.getByLabelText('Région'), 'Analamanga')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('108 000 000 Ar', { exact: false })).toBeInTheDocument()
    expect(body).toMatchObject({
      surface: 120,
      levels: 1,
      region: 'Analamanga',
      construction_type: 'maconnerie_briques',
    })
    expect(authorization).toBeNull()
    expect(screen.getByText('Vérifiez la surface.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Créez un compte' })).toBeInTheDocument()
  })

  it('valide les bornes avant tout appel', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', () => {
        calls++
        return HttpResponse.json(estimate())
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.clear(screen.getByLabelText(/Surface habitable/))
    await user.type(screen.getByLabelText(/Surface habitable/), '5')
    await user.clear(screen.getByLabelText(/Nombre de niveaux/))
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('9 m² au minimum.')).toBeInTheDocument()
    expect(screen.getByText('Niveaux : saisissez un nombre.')).toBeInTheDocument()
    expect(calls).toBe(0)
  })

  it('reporte les erreurs du serveur sur les champs', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Invalide',
              fields: [{ field: 'rooms', message: 'Trop de pièces.' }],
            },
          },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Trop de pièces.')).toBeInTheDocument()
  })

  it('permet au client d’enregistrer la simulation', async () => {
    let saved: Record<string, unknown> = {}
    const { user, router } = renderAs(
      clientUser(),
      '/simulation',
      '/simulation',
      <SimulationPage />,
      [
        http.post('/api/v1/simulations/estimate', () =>
          HttpResponse.json(estimate({ method: 'modele', model_version: 3 })),
        ),
        http.post('/api/v1/simulations', async ({ request }) => {
          saved = (await request.json()) as Record<string, unknown>
          return HttpResponse.json(simulation({ id: 'sim-9' }), { status: 201 })
        }),
      ],
      [{ path: '/simulations', element: <h1>Liste</h1> }],
    )
    await user.click(await screen.findByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Modèle de prédiction v3')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Nom de la simulation/), '  Villa  ')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/simulations'))
    expect(saved).toMatchObject({ label: 'Villa', surface: 100 })
  })
})

describe('Page de simulation selon la session', () => {
  const open = (account: SessionUser | null) => {
    if (account) setCsrfCookie()
    server.use(
      http.post('/api/v1/auth/refresh', () =>
        account ? HttpResponse.json(authenticated(account)) : new HttpResponse(null, { status: 401 }),
      ),
      http.post('/api/v1/simulations/estimate', () => HttpResponse.json(estimate())),
      http.post('/api/v1/simulations', () => HttpResponse.json(simulation({ id: 'sim-9' }), { status: 201 })),
    )
    return renderRoutes(
      [
        { element: <SimulationLayout />, children: [{ path: '/simulation', element: <SimulationPage /> }] },
        { path: '*', element: <p>autre page</p> },
      ],
      '/simulation',
    )
  }

  it('visiteur : menu public et invitation à se connecter', async () => {
    open(null)
    expect(await screen.findByRole('heading', { name: 'Simuler ma construction' })).toBeInTheDocument()
    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('link', { name: 'Connexion' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Menu du profil' })).not.toBeInTheDocument()
  })

  it('client : reste dans son espace et passe directement à la demande d’étude', async () => {
    const { user, router } = open(clientUser())
    expect(await screen.findByRole('heading', { name: 'Nouvelle simulation' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Menu du profil' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Fonctionnalités' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.getByTestId('fond-plan')).toHaveAttribute('aria-hidden', 'true')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    await user.click(await screen.findByRole('button', { name: 'Enregistrer et demander une étude' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/demandes/nouvelle'))
    expect(router.state.location.search).toBe('?simulation=sim-9')
  })

  it('ingénieur : estimation sans enregistrement', async () => {
    const { user } = open(engineerUser())
    await user.click(await screen.findByRole('button', { name: 'Estimer' }))
    expect(await screen.findByRole('heading', { name: 'Estimation' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Créez un compte' })).not.toBeInTheDocument()
  })
})

describe('Mes simulations', () => {
  it('liste, propose une demande et supprime', async () => {
    let deleted = ''
    const sims = [simulation(), simulation({ id: 'sim-2', label: null })]
    const { user } = renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json(deleted ? sims.slice(1) : sims)),
      http.delete('/api/v1/simulations/:id', ({ params }) => {
        deleted = String(params.id)
        return new HttpResponse(null, { status: 204 })
      }),
    ])
    expect(await screen.findByText('Maison familiale')).toBeInTheDocument()
    expect(screen.getByText('Simulation sans nom')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Créer une demande' })[0]).toHaveAttribute(
      'href',
      '/demandes/nouvelle?simulation=sim-1',
    )
    await user.click(screen.getByRole('button', { name: 'Actions pour Maison familiale' }))
    await user.click(screen.getByRole('menuitem', { name: 'Supprimer' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(screen.queryByText('Maison familiale')).not.toBeInTheDocument())
    expect(deleted).toBe('sim-1')
  })

  it('recherche, trie et limite la comparaison à trois simulations', async () => {
    const sims = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((label, i) =>
      simulation({ id: `sim-${i}`, label, surface: 100 - i }),
    )
    const { user } = renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json(sims)),
    ])
    for (const name of ['Alpha', 'Bravo', 'Charlie'])
      await user.click(await screen.findByLabelText(`Comparer ${name}`))
    expect(screen.getByLabelText('Comparer Delta')).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Comparer' })).toHaveAttribute(
      'href',
      '/simulations/comparer?ids=sim-0,sim-1,sim-2',
    )
    await user.selectOptions(screen.getByLabelText('Trier par'), 'surface')
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Delta')
    await user.type(screen.getByLabelText('Rechercher une simulation'), 'introuvable')
    expect(await screen.findByText('Aucun résultat')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }))
    expect(screen.getByText('Alpha')).toBeInTheDocument()
  })

  it('compare sans désigner de meilleure simulation', async () => {
    renderAs(
      clientUser(),
      '/simulations/comparer?ids=sim-1,sim-2',
      '/simulations/comparer',
      <CompareSimulationsPage />,
      [
        http.get('/api/v1/simulations', () =>
          HttpResponse.json([simulation(), simulation({ id: 'sim-2', label: 'Plus grande', surface: 200 })]),
        ),
      ],
    )
    expect(await screen.findByRole('rowheader', { name: /Surface habitable \(valeurs/ })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Toiture' })).toBeInTheDocument()
    expect(screen.queryByText(/meilleure|recommandée/i)).not.toBeInTheDocument()
  })

  it('montre le détail par onglets et renomme', async () => {
    let current = simulation()
    let body: Record<string, unknown> = {}
    const { user } = renderAs(
      clientUser(),
      '/simulations/sim-1?onglet=budget',
      '/simulations/:id',
      <SimulationDetailPage />,
      [
        http.get('/api/v1/simulations/sim-1', () => HttpResponse.json(current)),
        http.put('/api/v1/simulations/sim-1', async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          current = { ...current, label: 'Maison bis' }
          return HttpResponse.json(current)
        }),
      ],
    )
    expect(await screen.findByText('Référentiel de coûts de la plateforme')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Budget' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('button', { name: 'Actions pour Maison familiale' }))
    await user.click(screen.getByRole('menuitem', { name: 'Renommer ou modifier' }))
    const name = within(await screen.findByRole('dialog')).getByLabelText('Nom de la simulation')
    await user.clear(name)
    await user.type(name, 'Maison bis')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Maison bis' })).toBeInTheDocument()
    expect(body).toMatchObject({ label: 'Maison bis', surface: current.surface })
  })

  it('affiche un état vide', async () => {
    renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json([])),
    ])
    expect(await screen.findByText('Aucune simulation')).toBeInTheDocument()
  })
})
