import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { engineerUser, estimate, renderAs } from '@/test/business'
import { renderPage } from '@/test/render'
import { server } from '@/test/server'

import { AiPlanningToolsPage } from './AiPlanningToolsPage'
import { SimulationPage } from '../simulation/SimulationPage'
import { AiProjectPage } from './AiProjectPage'
import type { AiCatalog } from './types'

const catalog: AiCatalog = {
  models: ['ML01', 'ML02', 'ML03', 'ML04', 'ML05', 'ML06'].map((code) => ({
    code,
    name: code,
    available: true,
  })),
  building_types: { maison_individuelle: 'Maison individuelle', villa: 'Villa' },
  regions: ['Analamanga', 'Sava'],
  trained_regions: ['Analamanga'],
  optional_choices: { finishing_level: { standard: 'Standard' }, roof_type: { inclinee: 'Inclinée' } },
  stages: { E02: 'Fondations', E03: 'Gros œuvre' },
  tasks: { T03: 'Bétonnage', T10: 'Installation électrique' },
  task_units: { T03: 'm³', T10: 'points' },
  task_stages: { T03: ['E02', 'E03'], T10: ['E04'] },
  task_materials: { T03: ['béton armé M25'], T10: ['point électrique'] },
  ml06_tasks: ['T03'],
  notice: 'Estimation indicative.',
}

describe('Estimation par IA', () => {
  it('projet : envoie les champs vides comme inconnus et montre les valeurs complétées', async () => {
    let body: Record<string, unknown> = {}
    let authorization: string | null = 'non lu'
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.get('/api/v1/ai/catalog', () => HttpResponse.json(catalog)),
      http.post('/api/v1/ai/project', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        authorization = request.headers.get('Authorization')
        return HttpResponse.json({
          cost_mga: 150_000_000,
          cost_m2_mga: 1_250_000,
          duration_months: 6.5,
          materials: [{ code: 'ciment_kg', label: 'Ciment', unit: 'kg', quantity: 12000 }],
          completed: [{ field: 'Toiture', value: 'Inclinée' }],
          warnings: ['Région hors entraînement.'],
          notice: 'Estimation indicative.',
        })
      }),
    )
    const { user } = renderPage(<AiProjectPage />, '/simulation/ia')
    await screen.findByRole('option', { name: 'Villa' })
    await user.selectOptions(screen.getByLabelText(/Niveau de finition/), 'standard')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('150 000 000 Ar', { exact: false })).toBeInTheDocument()
    expect(body).toMatchObject({
      surface_m2: 120,
      num_floors: 1,
      building_type: 'maison_individuelle',
      finishing_level: 'standard',
      roof_type: null,
      start_month: null,
    })
    expect(authorization).toBeNull()
    expect(screen.getByText('Toiture : Inclinée')).toBeInTheDocument()
    expect(screen.getByText('Région hors entraînement.')).toBeInTheDocument()
    expect(screen.getByText('Estimation indicative.')).toBeInTheDocument()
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
    const { user } = renderAs(engineerUser(), '/outils-ia', '/outils-ia', <AiPlanningToolsPage />)
    await user.selectOptions(await screen.findByLabelText(/^Tâche/), 'T10')
    expect(screen.getByLabelText(/Quantité de travaux \(points\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Estimer la tâche' }))
    expect(await screen.findByText('48 h')).toBeInTheDocument()
    expect(body).toMatchObject({ task_type: 'T10', material_type: 'point électrique', stage_code: 'E04' })
    expect(screen.getByText(/non couverte par ML06/)).toBeInTheDocument()
  })

  it('simulation classique : les deux estimations côte à côte, avec l’écart et les adaptations', async () => {
    let aiBody: Record<string, unknown> = {}
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', () => HttpResponse.json(estimate())),
      http.post('/api/v1/ai/simulation', async ({ request }) => {
        aiBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({
          cost_mga: 129_600_000,
          cost_m2_mga: 1_080_000,
          duration_months: 2.5,
          materials: [{ code: 'ciment_kg', label: 'Ciment', unit: 'kg', quantity: 12000 }],
          completed: [{ field: 'Fondations', value: 'Semelles isolées' }],
          adaptations: ['Le nombre de pièces n’est pas utilisé par les modèles d’IA.'],
          warnings: [],
          notice: 'Estimation indicative.',
        })
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.clear(screen.getByLabelText(/Surface habitable/))
    await user.type(screen.getByLabelText(/Surface habitable/), '120')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    const table = await screen.findByRole('table', { name: 'Estimation classique et estimation par IA' })
    expect(aiBody).toMatchObject({ surface: 120, construction_type: 'maconnerie_briques', roof_type: 'tole' })
    const cost = within(table).getByRole('row', { name: /Coût total/ })
    expect(cost).toHaveTextContent('108 000 000 Ar')
    expect(cost).toHaveTextContent('129 600 000 Ar')
    expect(cost).toHaveTextContent('+20 %')
    await user.click(screen.getByText('Détail de l’estimation par IA'))
    expect(screen.getByText(/nombre de pièces n’est pas utilisé/)).toBeVisible()
    expect(
      screen.getByText('Fondations : Semelles isolées (complété : valeur la plus courante)'),
    ).toBeVisible()
  })

  it('simulation classique : estimation IA indisponible sous 20 m², la simulation reste affichée', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', () => HttpResponse.json(estimate())),
      http.post('/api/v1/ai/simulation', () =>
        HttpResponse.json(
          { error: { code: 'surface_too_small', message: 'Les modèles d’IA demandent au moins 20 m².' } },
          { status: 400 },
        ),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    expect(await screen.findByText('Les modèles d’IA demandent au moins 20 m².')).toBeInTheDocument()
    expect(screen.getByText('108 000 000 Ar', { exact: false })).toBeInTheDocument()
  })

  it('simulation classique : les précisions facultatives saisies partent vers l’IA, les vides non', async () => {
    let aiBody: Record<string, unknown> = {}
    let classicBody: Record<string, unknown> = {}
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/simulations/estimate', async ({ request }) => {
        classicBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(estimate())
      }),
      http.post('/api/v1/ai/simulation', async ({ request }) => {
        aiBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({
          cost_mga: 1,
          cost_m2_mga: 1,
          duration_months: 1,
          materials: [],
          completed: [],
          adaptations: [],
          warnings: [],
          notice: '',
        })
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    expect(screen.getByText('Précisions facultatives')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Mois de démarrage'), '3')
    await user.type(screen.getByLabelText('Hauteur sous plafond (m)'), '2.9')
    await user.selectOptions(screen.getByLabelText('Pente du terrain'), 'forte')
    await user.click(screen.getByRole('button', { name: 'Estimer' }))
    await screen.findByRole('table', { name: 'Estimation classique et estimation par IA' })
    expect(aiBody).toMatchObject({ start_month: 3, floor_height: 2.9, terrain_slope: 'forte' })
    expect(aiBody).not.toHaveProperty('foundation_type')
    expect(aiBody).not.toHaveProperty('site_accessibility')
    // La simulation classique reste inchangée : elle ne reçoit pas ces précisions.
    expect(classicBody).not.toHaveProperty('terrain_slope')
  })
})
