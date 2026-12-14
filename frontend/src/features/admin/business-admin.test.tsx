import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { PredictionModel } from '@/features/business/types'
import { adminUser, renderAs } from '@/test/business'

import { EstimationPage } from './EstimationPage'
import { ServicesPage } from './ServicesPage'

const metrics = (mape: number) => ({ mae: 1, mape, r2: 0.9 })
const model = (overrides: Partial<PredictionModel> = {}): PredictionModel => ({
  id: 'm-1',
  version: 1,
  algorithm: 'ridge',
  sample_count: 20,
  metrics: {
    folds: 5,
    alpha: 1,
    cost: metrics(8),
    duration: metrics(9),
    baseline_rules: { cost: metrics(15), duration: metrics(12) },
    better_than_rules: true,
  },
  active: false,
  created_at: '2026-12-05T08:00:00Z',
  ...overrides,
})

const estimationHandlers = (models: () => PredictionModel[], extra: Parameters<typeof renderAs>[4] = []) => [
  http.get('/api/v1/admin/estimation/references', () =>
    HttpResponse.json([
      {
        code: 'cost.base_m2',
        category: 'cout',
        label: 'Coût de base',
        unit: 'Ar/m²',
        value: 900000,
        updated_at: null,
      },
    ]),
  ),
  http.get('/api/v1/admin/estimation/reference-projects', () => HttpResponse.json([])),
  http.get('/api/v1/admin/estimation/models', () => HttpResponse.json(models())),
  ...extra,
]

describe('Estimation et prédiction (administration)', () => {
  it('enregistre seulement les références modifiées', async () => {
    let body: unknown = null
    const { user } = renderAs(
      adminUser(),
      '/admin/estimation',
      '/admin/estimation',
      <EstimationPage />,
      estimationHandlers(
        () => [],
        [
          http.put('/api/v1/admin/estimation/references', async ({ request }) => {
            body = await request.json()
            return HttpResponse.json([])
          }),
        ],
      ),
    )
    const input = await screen.findByLabelText('Coût de base (Ar/m²)')
    expect(screen.getByRole('button', { name: /^Enregistrer/ })).toBeDisabled()
    await user.clear(input)
    await user.type(input, '950000')
    await user.click(screen.getByRole('button', { name: 'Enregistrer (1)' }))
    expect(await screen.findByText(/Référentiel enregistré/)).toBeInTheDocument()
    expect(body).toEqual({ items: [{ code: 'cost.base_m2', value: 950000 }] })
  })

  it('importe un CSV et affiche les erreurs ligne par ligne', async () => {
    const { user, container } = renderAs(
      adminUser(),
      '/admin/estimation',
      '/admin/estimation',
      <EstimationPage />,
      estimationHandlers(
        () => [],
        [
          http.post('/api/v1/admin/estimation/reference-projects/import', () =>
            HttpResponse.json({ imported: 0, errors: ['Ligne 2 : surface invalide.'] }),
          ),
        ],
      ),
    )
    await screen.findByText('Chantiers de référence')
    const file = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!file) throw new Error('champ fichier absent')
    await user.upload(file, new File(['surface;levels\n5;1\n'], 'ref.csv', { type: 'text/csv' }))
    expect(await screen.findByText('Ligne 2 : surface invalide.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Modèle de fichier' })).toHaveAttribute(
      'download',
      'chantiers-reference.csv',
    )
  })

  it('entraîne, active puis revient aux règles', async () => {
    let models: PredictionModel[] = [
      model({ id: 'm-0', version: 1, metrics: { ...model().metrics, better_than_rules: false } }),
    ]
    const { user } = renderAs(
      adminUser(),
      '/admin/estimation',
      '/admin/estimation',
      <EstimationPage />,
      estimationHandlers(
        () => models,
        [
          http.post('/api/v1/admin/estimation/models/train', () => {
            const trained = model({ id: 'm-2', version: 2 })
            models = [trained, ...models]
            return HttpResponse.json(trained, { status: 201 })
          }),
          http.post('/api/v1/admin/estimation/models/:id/activate', ({ params }) => {
            models = models.map((m) => ({ ...m, active: m.id === params.id }))
            return HttpResponse.json(models.find((m) => m.active))
          }),
          http.post('/api/v1/admin/estimation/models/deactivate', () => {
            models = models.map((m) => ({ ...m, active: false }))
            return new HttpResponse(null, { status: 204 })
          }),
        ],
      ),
    )
    expect(await screen.findByText('Moins bonne que les règles')).toBeInTheDocument()
    expect(screen.getByText('aucune version sélectionnée')).toBeInTheDocument()
    const alpha = screen.getByLabelText('Régularisation (alpha)')
    await user.clear(alpha)
    await user.type(alpha, '0')
    await user.click(screen.getByRole('button', { name: 'Entraîner' }))
    expect(await screen.findByText('Alpha doit être compris entre 0,001 et 1 000.')).toBeInTheDocument()
    await user.clear(alpha)
    await user.type(alpha, '2')
    await user.click(screen.getByRole('button', { name: 'Entraîner' }))
    expect(await screen.findByText(/Modèle v2 entraîné, non activé/)).toBeInTheDocument()
    const v2 = (await screen.findByText(/Version 2/)).closest('li')
    if (!v2) throw new Error('version 2 absente')
    await user.click(within(v2).getByRole('button', { name: 'Activer' }))
    expect(await screen.findByText('modèle v2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Désactiver la comparaison' }))
    expect(await screen.findByText('aucune version sélectionnée')).toBeInTheDocument()
  })
})

describe('Catalogue des prestations', () => {
  it('crée une prestation après validation', async () => {
    let services = [
      {
        id: 's-1',
        designation: 'Fouilles',
        category: 'Terrassement',
        unit: 'm³',
        unit_price: 25000,
        active: true,
      },
    ]
    let body: Record<string, unknown> = {}
    const { user } = renderAs(adminUser(), '/admin/prestations', '/admin/prestations', <ServicesPage />, [
      http.get('/api/v1/admin/services', () => HttpResponse.json(services)),
      http.post('/api/v1/admin/services', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        const created = { id: 's-2', ...body } as (typeof services)[number]
        services = [...services, created]
        return HttpResponse.json(created, { status: 201 })
      }),
    ])
    expect(await screen.findByText('Fouilles')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nouvelle prestation' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findAllByText('Ce champ est obligatoire.')).toHaveLength(2)
    await user.type(within(dialog).getByLabelText('Désignation'), 'Enduit')
    await user.type(within(dialog).getByLabelText('Catégorie'), 'Finitions')
    await user.clear(within(dialog).getByLabelText(/Prix indicatif/))
    await user.type(within(dialog).getByLabelText(/Prix indicatif/), '12000')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Prestation créée.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Enduit')).toBeInTheDocument())
    expect(body).toMatchObject({
      designation: 'Enduit',
      category: 'Finitions',
      unit_price: 12000,
      active: true,
    })
  })
})

it('configure le taux proposé aux nouveaux devis sans valeur implicite', async () => {
  let rate: number | null = null
  const { user } = renderAs(adminUser(), '/admin/prestations', '/admin/prestations', <ServicesPage />, [
    http.get('/api/v1/admin/services', () => HttpResponse.json([])),
    http.get('/api/v1/admin/quotes/settings', () => HttpResponse.json({ default_tax_rate: rate })),
    http.put('/api/v1/admin/quotes/settings', async ({ request }) => {
      rate = ((await request.json()) as { default_tax_rate: number | null }).default_tax_rate
      return HttpResponse.json({ default_tax_rate: rate })
    }),
  ])
  const input = await screen.findByLabelText('Taux de TVA par défaut (%)')
  await waitFor(() => expect(input).toBeEnabled())
  expect(input).toHaveValue(null)
  await user.type(input, '17.5')
  await user.click(screen.getByRole('button', { name: 'Enregistrer le taux' }))
  expect(await screen.findByText('Taux proposé enregistré.')).toBeInTheDocument()
  expect(rate).toBe(17.5)
})
