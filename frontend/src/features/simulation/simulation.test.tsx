import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { clientUser, estimate, renderAs, simulation } from '@/test/business'
import { renderPage } from '@/test/render'
import { server } from '@/test/server'

import { MySimulationsPage } from './MySimulationsPage'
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
    expect(screen.getAllByRole('link', { name: 'Demander une étude' })[0]).toHaveAttribute(
      'href',
      '/demandes/nouvelle?simulation=sim-1',
    )
    await user.click(screen.getByRole('button', { name: 'Supprimer la simulation Maison familiale' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(screen.queryByText('Maison familiale')).not.toBeInTheDocument())
    expect(deleted).toBe('sim-1')
  })

  it('affiche un état vide', async () => {
    renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json([])),
    ])
    expect(await screen.findByText('Aucune simulation')).toBeInTheDocument()
  })
})
