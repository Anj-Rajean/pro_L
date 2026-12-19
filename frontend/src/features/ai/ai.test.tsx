import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { aiCatalog, aiResult } from '@/test/ai'
import { engineerUser, estimate, renderAs } from '@/test/business'
import { renderPage, renderRoutes } from '@/test/render'
import { server } from '@/test/server'

import { SimulationPage } from '../simulation/SimulationPage'
import { TaskTool } from '../planning/EstimateForms'
import type { AiTaskResult } from './types'
import { AiProjectPage } from './AiProjectPage'

const catalog = aiCatalog()

describe('Estimation par IA', () => {
  it('projet : les 20 variables préremplies partent typées ; quantités, commande et ouvriers affichés', async () => {
    let body: Record<string, unknown> = {}
    let authorization: string | null = 'non lu'
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        authorization = request.headers.get('Authorization')
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<AiProjectPage />, '/simulation/ia')
    const soil = await screen.findByLabelText(/Nature du sol/)
    expect(soil).toHaveValue('laterite_ferme')
    expect(screen.getByLabelText(/Surface habitable/)).toHaveValue(150)
    await user.selectOptions(soil, 'rocheux')
    await user.selectOptions(screen.getByLabelText(/^Zone cyclonique/), '1')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('245 700 000 Ar', { exact: false })).toBeInTheDocument()
    expect(Object.keys(body)).toHaveLength(20)
    expect(body).toMatchObject({
      nature_sol: 'rocheux',
      zone_cyclonique: true,
      surface_habitable_m2: 150,
      hauteur_sous_plafond_m: 3,
      mois_demarrage: 5,
      distance_depot_materiaux_km: 8,
      region: 'Analamanga',
      materiau_mur_principal: 'brique_cuite',
    })
    expect(authorization).toBeNull()
    expect(screen.getByText(/212 jours : gros œuvre 106 j, second œuvre 106 j/)).toBeInTheDocument()
    expect(screen.getByText('23 ouvriers')).toBeInTheDocument()
    expect(screen.getByText(/main-d’œuvre 35 % du coût/)).toBeInTheDocument()
    const quantities = screen.getByRole('table', { name: 'Quantités de matériaux estimées' })
    expect(within(quantities).getByRole('row', { name: /Ciment/ })).toHaveTextContent('671 sacs de 50 kg')
    const order = screen.getByRole('table', { name: 'Bon de commande' })
    expect(within(order).getByRole('row', { name: /Total des barres/ })).toHaveTextContent('935 barres')
    expect(within(order).getByRole('row', { name: /^Sable/ })).toHaveTextContent('12 camions de 6 m³')
    const costs = screen.getByRole('table', { name: 'Coût des matériaux estimé' })
    expect(within(costs).getByRole('row', { name: /Total des matériaux/ })).toHaveTextContent(
      '114 085 000 Ar',
    )
    // La liste des valeurs proposées non modifiées n'est plus affichée.
    expect(screen.queryByText('Valeurs proposées non modifiées')).toBeNull()
    expect(screen.getByText('Estimation indicative.')).toBeInTheDocument()
  })

  it('projet : terrain en pente sans mur de soutènement signalé sur le champ, sans appel', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/ai/project', () => {
        calls++
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<AiProjectPage />, '/simulation/ia')
    await user.selectOptions(await screen.findByLabelText(/Nature du sol/), 'pente_forte')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByLabelText(/Mur de soutènement/)).toHaveAccessibleDescription(
      /terrain en pente demande un mur/,
    )
    expect(calls).toBe(0)
  })

  it('projet : sans coût des matériaux, l’avertissement est affiché et aucun tableau inventé', async () => {
    server.use(
      http.post('/api/v1/ai/project', () =>
        HttpResponse.json(
          aiResult({ material_costs: null, warnings: ['Coût des matériaux non estimé : « Rocheux ».'] }),
        ),
      ),
    )
    const { user } = renderPage(<AiProjectPage />, '/simulation/ia')
    await user.click(await screen.findByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText(/Coût des matériaux non estimé/)).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Coût des matériaux estimé' })).toBeNull()
  })

  it('tâche : le matériau et l’étape suivent la tâche, aucun matériau hors ML06', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.get('/api/v1/ai/catalog', () => HttpResponse.json(catalog)),
      http.post('/api/v1/ai/task', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({
          unit: 'points',
          labour_hours: 48,
          duration_days: 1,
          materials: null,
          warnings: [],
          notice: 'Estimation indicative.',
        })
      }),
    )
    const { user } = renderAs(
      engineerUser(),
      '/outils-ia',
      '/outils-ia',
      <TaskTool
        catalog={catalog}
        defaults={{}}
        onEdit={() => {}}
        predict={async ({ parameters }) => {
          const response = await fetch('/api/v1/ai/task', {
            method: 'POST',
            body: JSON.stringify(parameters),
          })
          return (await response.json()) as AiTaskResult
        }}
      />,
    )
    await user.selectOptions(await screen.findByLabelText(/Type de tâche du modèle/), 'T10')
    expect(screen.getByLabelText(/Quantité de travaux \(points\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Estimer la tâche' }))
    expect(await screen.findByText('48 h')).toBeInTheDocument()
    expect(body).toMatchObject({ task_type: 'T10', material_type: 'point électrique', stage_code: 'E04' })
    expect(screen.getByText(/non couverte par ML06/)).toBeInTheDocument()
  })

  it('simulation classique : seule l’IA est appelée, les 20 variables du modèle partent', async () => {
    let aiBody: Record<string, unknown> = {}
    let classicCalls = 0
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', () => {
        classicCalls++
        return HttpResponse.json(estimate())
      }),
      http.post('/api/v1/ai/project', async ({ request }) => {
        aiBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const surface = await screen.findByLabelText(/Surface habitable/)
    await user.clear(surface)
    await user.type(surface, '120')
    await user.selectOptions(screen.getByLabelText(/Matériau des murs/), 'parpaing_creux')
    await user.selectOptions(screen.getByLabelText(/Situation du terrain/), 'centre_urbain')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    const results = await screen.findByRole('region', { name: 'Résultat de l’estimation' })
    expect(aiBody).toMatchObject({
      surface_habitable_m2: 120,
      nb_niveaux: 2,
      nb_chambres: 5,
      nb_sdb_wc: 3,
      standing: 'standard',
      region: 'Analamanga',
      zone_urbaine_rurale: 'centre_urbain',
      materiau_mur_principal: 'parpaing_creux',
      type_toiture: 'tole_bac_prelaquee',
      annee: 2026,
      mois_demarrage: 5,
      distance_route_carrossable_m: 0,
      distance_depot_materiaux_km: 8,
      nature_sol: 'laterite_ferme',
      zone_cyclonique: false,
      hauteur_sous_plafond_m: 3,
      mur_soutenement_m2: 0,
      installation_solaire: 'aucune',
      autonomie_eau: 'cuve_surpresseur',
    })
    expect(Object.keys(aiBody)).toHaveLength(20)
    expect(classicCalls).toBe(0)
    expect(screen.queryByRole('table', { name: 'Estimation classique et estimation par IA' })).toBeNull()
    expect(screen.queryByText(/nombre de pièces n’est pas utilisé/)).toBeNull()
    expect(results).toHaveTextContent('120 m²')
    expect(results).toHaveTextContent('1 638 000 Ar / m²')
    expect(results).toHaveTextContent('212 jours')
    expect(results).toHaveTextContent('Gros œuvre')
    expect(results).toHaveTextContent('Second œuvre')
    expect(results).toHaveTextContent('23 personnes')
    expect(results).toHaveTextContent('Ciment 50 kg')
    expect(results).toHaveTextContent('284,74 sacs × 41 000 Ar')
    expect(results).toHaveTextContent('11 674 400 Ar')
    expect(results).not.toHaveTextContent('258 584 000 Ar')
    expect(results).not.toHaveTextContent('ml_complet_v1')
  })

  it('conserve les quantités sans inventer de prix ni d’effectif', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () =>
        HttpResponse.json(aiResult({ relational: null, labour: null, material_costs: null })),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.click(await screen.findByRole('button', { name: 'Estimer' }))
    const results = await screen.findByRole('region', { name: 'Résultat de l’estimation' })
    expect(results).toHaveTextContent('671 sacs de 50 kg')
    expect(results).toHaveTextContent('Prix unitaires indisponibles')
    expect(results).toHaveTextContent('Non estimée')
  })

  it('simulation : hors du domaine de l’IA, l’erreur est affichée sur le champ', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () =>
        HttpResponse.json(
          {
            error: {
              code: 'out_of_domain',
              message: 'Indiquez la région : le modèle en a besoin.',
              fields: [{ field: 'region', message: 'Indiquez la région : le modèle en a besoin.' }],
            },
          },
          { status: 400 },
        ),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const region = await screen.findByLabelText('Région')
    fireEvent.change(region, { target: { value: '' } })
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Indiquez la région : le modèle en a besoin.')).toBeInTheDocument()
    expect(region).toHaveAccessibleDescription(/Indiquez la région/)
    expect(screen.queryByRole('region', { name: 'Résultat de l’estimation' })).toBeNull()
  })

  it('simulation : un champ hors bornes est signalé sur son champ, sans appel au serveur', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () => {
        calls++
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const rooms = await screen.findByLabelText(/^Chambres/)
    await user.clear(rooms)
    await user.type(rooms, '0')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Le modèle accepte de 1 à 20.')).toBeInTheDocument()
    expect(rooms).toHaveAccessibleDescription(/de 1 à 20/)
    expect(calls).toBe(0)
  })

  it('simulation : une erreur du serveur est rattachée à son champ', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Certaines données sont invalides.',
              fields: [{ field: 'nb_sdb_wc', message: 'Valeur inconnue du modèle.' }],
            },
          },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.click(await screen.findByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Valeur inconnue du modèle.')).toBeInTheDocument()
    expect(screen.getByLabelText(/Salles d’eau et WC|Salles d'eau et WC/)).toHaveAccessibleDescription(
      /Valeur inconnue/,
    )
  })

  it('simulation : un modèle indisponible affiche l’erreur sans repli', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () =>
        HttpResponse.json(
          { error: { code: 'model_unavailable', message: 'Modèle ml_complet introuvable.' } },
          { status: 503 },
        ),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.click(await screen.findByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Modèle ml_complet introuvable.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Résultat de l’estimation' })).toBeNull()
  })

  it('conserve les valeurs en passant de la simulation classique à la simulation avancée et inversement', async () => {
    const { user, router } = renderRoutes(
      [
        { path: '/simulation', element: <SimulationPage /> },
        { path: '/simulation/ia', element: <AiProjectPage /> },
      ],
      '/simulation',
    )
    const surface = await screen.findByLabelText(/Surface habitable/)
    await user.clear(surface)
    await user.type(surface, '180')
    await user.selectOptions(screen.getByLabelText(/Matériau des murs/), 'parpaing_creux')
    await user.selectOptions(screen.getByLabelText(/Situation du terrain/), 'centre_urbain')
    await user.click(screen.getByRole('link', { name: 'Saisir toutes les variables du modèle' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/simulation/ia'))
    expect(await screen.findByLabelText(/Nature du sol/)).toHaveValue('laterite_ferme')
    expect(screen.getByLabelText(/Surface habitable/)).toHaveValue(180)
    expect(screen.getByLabelText(/Matériau des murs/)).toHaveValue('parpaing_creux')
    expect(screen.getByLabelText(/Situation du terrain/)).toHaveValue('centre_urbain')
    await user.selectOptions(screen.getByLabelText(/Nature du sol/), 'rocheux')
    await user.click(screen.getByRole('link', { name: 'Simulation classique' }))
    expect(await screen.findByLabelText(/Surface habitable/)).toHaveValue(180)
    expect(screen.getByLabelText(/Matériau des murs/)).toHaveValue('parpaing_creux')
    expect(screen.getByLabelText(/Situation du terrain/)).toHaveValue('centre_urbain')
    await user.click(screen.getByRole('link', { name: 'Saisir toutes les variables du modèle' }))
    expect(await screen.findByLabelText(/Nature du sol/)).toHaveValue('rocheux')
  })
})
