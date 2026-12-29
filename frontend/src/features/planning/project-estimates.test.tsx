import { PlanningDialogs, type PlanningAction } from '../projects/PlanningDialogs'
import { TableView } from './TableView'
import { buildRows } from './model'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

import type { ProjectDetail } from '@/features/business/types'
import { ApiError } from '@/lib/api'
import type { AiQuantityInput, AiStageResult, AiTaskResult } from '../ai/types'
import {
  adminUser,
  clientUser,
  demand,
  ENGINEER,
  engineerUser,
  project,
  renderAs,
  task,
} from '@/test/business'
import { aiCatalog } from '@/test/ai'

import { AiTaskCostTable } from '../ai/AiResultParts'
import { StageTool, TaskTool } from './EstimateForms'
import { buildStageParameters, buildTaskParameters } from './estimateInputs'
import { ProjectEstimateDialog, ProjectEstimatesSection, type ProjectEstimate } from './ProjectEstimates'

const TASK_RESULT: AiTaskResult = {
  unit: 'm³',
  labour_hours: 96,
  duration_days: 2,
  materials: [{ code: 'cement', label: 'Ciment', unit: 'kg', quantity: 350 }],
  warnings: [],
  notice: 'Modèle expérimental.',
}

const STAGE_RESULT: AiStageResult = {
  duration_days: 4,
  warnings: [],
  notice: 'Durée indicative.',
}

const estimate = (over: Partial<ProjectEstimate> = {}): ProjectEstimate => ({
  id: 'e-1',
  kind: 'task',
  task_id: 't-1',
  stage_id: 's-1',
  target_name: 'Bétonnage',
  parameters: { workers: 6 },
  result: TASK_RESULT,
  model_version: 'ML05:abc',
  status: 'proposed',
  created_at: '2026-12-10T08:00:00Z',
  applied_at: null,
  retained: null,
  ...over,
})

const site = (over: Partial<ProjectDetail> = {}) =>
  project({
    engineer: ENGINEER,
    can_manage: true,
    start_date: '2027-01-04',
    stages: [{ id: 's-1', name: 'Gros œuvre', position: 1, progress: 0 }],
    tasks: [
      task({
        id: 't-1',
        name: 'Bétonnage',
        stage_id: 's-1',
        duration_days: 3,
        planned_workers: 6,
        target_quantity: 27,
        unit: 'm³',
      }),
      task({ id: 'lot', name: 'Lot', stage_id: 's-1', has_children: true }),
    ],
    materials: [
      {
        id: 'm-1',
        task_id: 't-1',
        name: 'Ciment',
        unit: 'kg',
        planned_quantity: 100,
        used_quantity: 20,
        unit_price: 500,
        planned_cost: 50_000,
        used_cost: 10_000,
        note: 'Facture conservée',
      },
    ],
    ...over,
  })

/** ML07 couvre le bétonnage du gros œuvre, avec cet écart habituel (%). */
const quantityCatalog = (
  gap_percent: number | null,
  inputs: AiQuantityInput[] = [],
): ReturnType<typeof aiCatalog> => ({
  ...aiCatalog(),
  ml07_tasks: ['T03'],
  task_quantities: { 'E03-T03': { gap_percent, inputs } },
})

const handlers = (estimates: ProjectEstimate[] = [], previews?: { task: unknown[]; stage: unknown[] }) => [
  http.get('/api/v1/projects/p-1/estimates', () => HttpResponse.json(estimates)),
  http.post('/api/v1/ai/task', async ({ request }) => {
    previews?.task.push(await request.json())
    return HttpResponse.json(TASK_RESULT)
  }),
  http.post('/api/v1/ai/stage', async ({ request }) => {
    previews?.stage.push(await request.json())
    return HttpResponse.json(STAGE_RESULT)
  }),
  http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
]

const catalogWithout = (code: string) => ({
  ...aiCatalog(),
  models: aiCatalog().models.map((model) => (model.code === code ? { ...model, available: false } : model)),
})

function Harness({ project: data }: { project: ProjectDetail }) {
  const [pending, setPending] = useState<PlanningAction | null>(null)
  return (
    <>
      <button onClick={() => setPending({ kind: 'stage', stage: null })}>Nouvelle étape</button>
      <TableView
        project={data}
        rows={buildRows(data, [])}
        today={0}
        onOpen={() => undefined}
        onAction={setPending}
      />
      <ProjectEstimatesSection project={data} />
      <PlanningDialogs project={data} pending={pending} onClose={() => setPending(null)} />
    </>
  )
}

const openTask = async (data = site(), extra = handlers()) => {
  const view = renderAs(
    engineerUser(),
    '/projets/p-1/planning',
    '/projets/:id/planning',
    <Harness project={data} />,
    extra,
  )
  await view.user.click(await screen.findByRole('button', { name: 'Actions de la tâche Bétonnage' }))
  await view.user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
  const dialog = await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ })
  await view.user.click(within(dialog).getByRole('button', { name: 'Estimation IA' }))
  await within(dialog).findByText('Durée avec cette équipe')
  return { ...view, dialog }
}

describe('Estimations du planning', () => {
  it('reconnaît l’appareil nommé et refuse un nombre décimal', () => {
    const base = aiCatalog()
    const catalog = {
      ...base,
      tasks: { ...base.tasks, T16: 'Équipements sanitaires' },
      task_units: { ...base.task_units, T16: 'unités' },
      task_stages: { ...base.task_stages, T16: ['E05'] },
      task_materials: { ...base.task_materials, T16: ['WC', 'lavabo', 'évier'] },
    }
    const build = (target_quantity: number) =>
      buildTaskParameters({
        catalog,
        project: site(),
        task: { name: 'Équipements sanitaires : lavabos', target_quantity, unit: 'u' },
      })
    expect(build(3).parameters).toMatchObject({ task_type: 'T16', material_type: 'lavabo' })
    expect(build(1.5).reason).toMatch(/nombre entier/)
  })

  it('joint à l’étape l’effectif moyen, seulement si chaque tâche a le sien', () => {
    const base = site().tasks[0]!
    const build = (planned_workers: number | null) =>
      buildStageParameters({
        catalog: aiCatalog(),
        project: site({
          tasks: [base, { ...base, id: 't-2', duration_days: 1, planned_workers }],
        }),
        stageId: 's-1',
        stageName: 'Gros œuvre',
        region: 'Analamanga',
      }).parameters
    expect(build(10)).toMatchObject({ average_workers: 7 })
    expect(build(null)).not.toHaveProperty('average_workers')
  })

  it('joint à l’étape le délai du contrat, seulement s’il est cohérent', () => {
    const build = (contract_end_date: string | null) =>
      buildStageParameters({
        catalog: aiCatalog(),
        project: site({ contract_end_date }),
        stageId: 's-1',
        stageName: 'Gros œuvre',
        region: 'Analamanga',
      }).parameters
    expect(build('2027-07-30')).toMatchObject({ site_start: '2027-01-04', site_end: '2027-07-30' })
    expect(build(null)).not.toHaveProperty('site_end')
    expect(build('2026-12-01')).not.toHaveProperty('site_end')
  })

  it('réserve la section à l’ingénieur responsable ou aux lecteurs globaux', async () => {
    const first = renderAs(
      clientUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <ProjectEstimatesSection project={site()} />,
      handlers(),
    )
    expect(screen.queryByText(/Historique des estimations/)).not.toBeInTheDocument()
    first.unmount()

    renderAs(
      adminUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <ProjectEstimatesSection project={site()} />,
      handlers(),
    )
    expect(await screen.findByText(/Historique des estimations/)).toBeInTheDocument()
  })

  it('sélectionne automatiquement les paramètres depuis la tâche, sans champs de prédiction', async () => {
    const previews = { task: [] as unknown[], stage: [] as unknown[] }
    const { dialog } = await openTask(
      site(),
      handlers(
        [estimate({ parameters: { task_type: 'T03', workers: 12, work_quantity: 90, stage_code: 'E02' } })],
        previews,
      ),
    )
    expect(within(dialog).queryByLabelText('Type de tâche du modèle')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Quantité de travaux (m³)')).not.toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: 'Vérifier et modifier les paramètres' }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByText('Durée avec cette équipe')).toBeVisible()
    expect(previews.task).toEqual([
      {
        task_type: 'T03',
        material_type: 'béton armé M25',
        stage_code: 'E03',
        work_quantity: 27,
        workers: 6,
        hours_per_day: 8,
        region: 'Analamanga',
      },
    ])
  })

  it('propose la quantité du bâtiment par ML07 avec sa fourchette', async () => {
    const bodies: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site({ surface: 150 })} />,
      [
        ...handlers(),
        http.get('/api/v1/ai/catalog', () => HttpResponse.json(quantityCatalog(15))),
        http.post('/api/v1/ai/quantity', async ({ request }) => {
          bodies.push(await request.json())
          return HttpResponse.json({
            unit: 'm³',
            quantity: 42,
            method: 'devis',
            low: 21,
            high: 84,
            formula: 'D’après : surface bâtie 150 m², 1 niveau',
            projects: 6,
            warnings: ['Ordre de grandeur tiré de 6 devis malgaches.'],
            notice: 'Indicatif.',
          })
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Bétonnage' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ }))
    await user.click(form.getByRole('button', { name: 'Plus d’options' }))
    await user.click(await form.findByRole('button', { name: 'IA · quantité prévue' }))
    expect(await form.findByText(/entre 21 et 84 m³.*surface bâtie 150 m².*6 devis malgaches/)).toBeVisible()
    expect(form.getByText('· estimé')).toBeVisible()
    expect(form.getByLabelText('Quantité prévue')).toHaveValue(27)
    await user.click(form.getByRole('button', { name: 'Accepter' }))
    expect(form.getByLabelText('Quantité prévue')).toHaveValue(42)
    expect(bodies).toEqual([
      { task_type: 'T03', stage_code: 'E03', surface_m2: 150, num_floors: 1, inputs: {} },
    ])
  })

  it('demande la donnée inconnue, ou la reprend d’une autre tâche du projet', async () => {
    const concrete: AiQuantityInput = {
      name: 'foundation_concrete',
      label: 'Volume de béton des fondations',
      unit: 'm³',
      maximum: 10_000,
      whole: false,
      default: null,
      known: null,
      hint: null,
      tasks: ['E02-T03'],
    }
    const bodies: unknown[] = []
    const open = async (current: ProjectDetail) => {
      const view = renderAs(
        engineerUser(),
        '/projets/p-1/planning',
        '/projets/:id/planning',
        <Harness project={current} />,
        [
          ...handlers(),
          http.get('/api/v1/ai/catalog', () => HttpResponse.json(quantityCatalog(15, [concrete]))),
          http.post('/api/v1/ai/quantity', async ({ request }) => {
            bodies.push(await request.json())
            return HttpResponse.json({
              unit: 'm³',
              quantity: 42,
              method: 'devis',
              low: 21,
              high: 84,
              formula: null,
              projects: 9,
              warnings: [],
              notice: '',
            })
          }),
        ],
      )
      await view.user.click(await screen.findByRole('button', { name: 'Actions de la tâche Bétonnage' }))
      await view.user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
      const form = within(await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ }))
      await view.user.click(form.getByRole('button', { name: 'Plus d’options' }))
      await view.user.click(await form.findByRole('button', { name: 'IA · quantité prévue' }))
      return { ...view, form }
    }
    const first = await open(site({ surface: 150 }))
    const field = first.form.getByLabelText('Volume de béton des fondations (m³)')
    expect(first.form.queryByText('Calcul en cours…')).not.toBeInTheDocument()
    expect(bodies).toEqual([])
    await first.user.type(field, '15{Enter}')
    await first.form.findByText(/entre 21 et 84 m³/)
    expect(bodies.at(-1)).toMatchObject({ inputs: { foundation_concrete: 15 } })
    first.unmount()

    const base = site({ surface: 150 })
    const second = await open({
      ...base,
      stages: [...base.stages, { ...base.stages[0]!, id: 's-0', name: 'Fondations', position: 0 }],
      tasks: [
        ...base.tasks,
        task({
          id: 't-0',
          name: 'Bétonnage des semelles',
          stage_id: 's-0',
          target_quantity: 12,
          unit: 'm³',
        }),
      ],
    })
    await second.form.findByText(/entre 21 et 84 m³/)
    expect(second.form.queryByLabelText('Volume de béton des fondations (m³)')).not.toBeInTheDocument()
    expect(bodies.at(-1)).toMatchObject({ inputs: { foundation_concrete: 12 } })
  })

  it('commence par les mesures du plan quand l’estimation est trop incertaine', async () => {
    const bodies: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site({ surface: 150 })} />,
      [
        ...handlers(),
        http.get('/api/v1/ai/catalog', () => HttpResponse.json(quantityCatalog(30))),
        http.post('/api/v1/ai/quantity', async ({ request }) => {
          const body = (await request.json()) as { measurements?: object }
          bodies.push(body)
          return HttpResponse.json({
            unit: 'm³',
            projects: body.measurements ? 0 : 6,
            warnings: ['À vérifier.'],
            notice: '',
            ...(body.measurements
              ? { quantity: 30, method: 'metre', low: null, high: null, formula: '150 m² × 0,2 m' }
              : { quantity: 42, method: 'devis', low: 21, high: 84, formula: null }),
          })
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Bétonnage' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ }))
    await user.click(form.getByRole('button', { name: 'Plus d’options' }))
    await user.click(await form.findByRole('button', { name: 'IA · quantité prévue' }))
    // Écart habituel de 30 % : rien n’est estimé tant que l’ingénieur ne le demande pas.
    expect(form.queryByText('Calcul en cours…')).not.toBeInTheDocument()
    expect(bodies).toEqual([])
    expect(form.getByLabelText('Surface des dalles (m²)')).toHaveValue(150)
    const thickness = form.getByLabelText('Épaisseur des dalles (m)')
    await user.type(thickness, '-1{Enter}')
    expect(form.getByText(/Valeur positive/)).toBeVisible()
    await user.clear(thickness)
    // Entrée calcule sans enregistrer la tâche.
    await user.type(thickness, '0.2{Enter}')
    expect(await form.findByText('150 m² × 0,2 m. À vérifier.')).toBeVisible()
    expect(form.getByText('· calculé')).toBeVisible()
    await user.click(form.getByRole('button', { name: 'Voir une estimation' }))
    await form.findByText(/entre 21 et 84 m³/)
    await user.click(form.getByRole('button', { name: 'Calculer avec les mesures du plan' }))
    await user.click(await form.findByRole('button', { name: 'Accepter' }))
    expect(form.getByLabelText('Quantité prévue')).toHaveValue(30)
    expect(bodies[0]).toEqual({
      task_type: 'T03',
      stage_code: 'E03',
      measurements: { slab_area: 150, slab_thickness: 0.2 },
    })
  })

  it('utilise le rendement de l’équipe pour la durée et l’estimation', async () => {
    const previews = { task: [] as unknown[], stage: [] as unknown[] }
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site()} />,
      handlers([], previews),
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Bétonnage' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ }))
    await user.click(await form.findByRole('button', { name: 'IA · durée' }))
    await form.findByRole('button', { name: 'Accepter' })
    expect(previews.task.at(-1)).not.toHaveProperty('daily_output')
    await user.click(form.getByRole('button', { name: 'Utiliser le rendement de l’équipe' }))
    await user.click(form.getByRole('button', { name: 'Calculer' }))
    expect(form.getByText('Indiquez cette valeur.')).toBeVisible()
    await user.type(form.getByLabelText('Quantité faite par jour (m³)'), '9')
    await user.click(form.getByRole('button', { name: 'Calculer' }))
    await waitFor(() => expect(previews.task.at(-1)).toMatchObject({ daily_output: 9 }))
    // La proposition reste ouverte, et l’estimation complète reprend le même rendement.
    expect(form.getByLabelText('Quantité faite par jour (m³)')).toHaveValue(9)
    const before = previews.task.length
    await user.click(form.getByRole('button', { name: 'Estimation IA' }))
    await waitFor(() => expect(previews.task.length).toBeGreaterThan(before))
    expect(previews.task.at(-1)).toMatchObject({ daily_output: 9 })
    // Un autre effectif : le rendement de l’ancienne équipe ne vaut plus.
    const workers = form.getByLabelText('Effectif prévu')
    await user.clear(workers)
    await user.type(workers, '3')
    await user.click(form.getByRole('button', { name: 'IA · durée' }))
    await waitFor(() => expect(previews.task.at(-1)).toMatchObject({ workers: 3 }))
    expect(previews.task.at(-1)).not.toHaveProperty('daily_output')
  })

  it('reprend le rendement conservé pour la même équipe seulement', () => {
    const parameters = (workers: number, daily_output?: number | null) =>
      buildTaskParameters({
        catalog: aiCatalog(),
        project: site(),
        task: {
          name: 'Bétonnage',
          stage_id: 's-1',
          target_quantity: 27,
          unit: 'm³',
          planned_workers: workers,
          ...(daily_output !== undefined && { daily_output }),
        },
        remembered: { task_type: 'T03', stage_code: 'E03', workers: 6, daily_output: 9 },
      }).parameters
    expect(parameters(6)).toMatchObject({ daily_output: 9 })
    expect(parameters(3)).not.toHaveProperty('daily_output')
    expect(parameters(6, null)).not.toHaveProperty('daily_output')
  })

  it('affiche le coût indicatif et nomme les matériaux sans prix', () => {
    render(
      <AiTaskCostTable
        cost={{
          labour_mga: 300_000,
          materials_mga: 287_000,
          total_mga: 587_000,
          lines: [
            { code: 'c', label: 'Ciment', unit: 'kg', quantity: 350, unit_price_mga: 820, cost_mga: 287_000 },
          ],
          unpriced: ['Eau'],
          basis: 'Prix indicatifs 2026.',
        }}
      />,
    )
    expect(screen.getByRole('row', { name: /Total partiel 587\s000 Ar/ })).toBeVisible()
    expect(screen.getByText('Sans prix, donc non compté : Eau.')).toBeVisible()
  })

  it('charge la prévision par étape à l’ouverture seulement', async () => {
    let calls = 0
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <ProjectEstimatesSection project={site()} />,
      [
        ...handlers(),
        http.get('/api/v1/projects/p-1/stage-forecast', () => {
          calls++
          return HttpResponse.json({
            stages: [
              {
                stage_id: 's-1',
                name: 'Gros œuvre',
                sources: ['Charpente et couverture'],
                days: 85,
                planned_days: 60,
                materials: [{ code: 'MAT_TOL', name: 'Tôle', unit: 'm²', quantity: 98, cost_mga: 3_528_000 }],
                materials_cost_mga: 3_528_000,
              },
              {
                stage_id: 's-2',
                name: 'Réception et clôture',
                sources: [],
                days: null,
                planned_days: null,
                materials: [],
                materials_cost_mga: 0,
              },
            ],
            unmatched: [{ label: 'VRD', days: 13 }],
            calendar_days: 190,
            costs: [{ label: 'Gros œuvre', amount_mga: 164_000_000 }],
            total_mga: 258_000_000,
            assumptions: ['Nature du sol : Latérite ferme'],
            warnings: [],
            model_version: 'v1',
            notice: 'Indicatif.',
          })
        }),
      ],
    )
    expect(calls).toBe(0)
    await user.click(await screen.findByText('Prévision par étape'))
    expect(await screen.findByRole('row', { name: /Gros œuvre.*60 j.*85 j/ })).toBeInTheDocument()
    expect(screen.getByText('Non estimée')).toBeInTheDocument()
    expect(screen.getByText(/VRD \(13 j\)/)).toBeInTheDocument()
    expect(calls).toBe(1)
  })

  it('propose une valeur à la fois et ne change que le champ accepté', async () => {
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site()} />,
      [
        ...handlers(),
        http.post('/api/v1/projects/p-1/planning/preview-dates', async ({ request }) => {
          expect(await request.json()).toEqual({ start_date: '2027-01-04', duration_days: 2 })
          return HttpResponse.json({ start_date: '2027-01-04', end_date: '2027-01-05' })
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Bétonnage' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ }))
    const click = async (name: string) => user.click(await form.findByRole('button', { name }))
    await click('Plus d’options')
    const duration = form.getByLabelText('Durée (jours ouvrés)')
    const workers = form.getByLabelText('Effectif prévu')
    const quantity = form.getByLabelText('Quantité prévue')
    await waitFor(() => expect(form.getByRole('button', { name: 'IA · durée' })).toBeEnabled())
    await click('IA · durée')
    expect(await form.findByText('2 jours ouvrés')).toBeVisible()
    expect(duration).toHaveValue(3)
    await click('Ignorer')
    expect(duration).toHaveValue(3)
    await click('IA · effectif prévu')
    expect(await form.findByText('4 ouvriers')).toBeVisible()
    await click('Accepter')
    expect(workers).toHaveValue(4)
    expect(duration).toHaveValue(3)
    await click('IA · durée')
    await click('Accepter')
    expect(duration).toHaveValue(2)
    expect(await form.findByText('Fin prévue · 5 janvier 2027')).toBeVisible()
    await click('IA · quantité prévue')
    expect(await form.findByText('18 m³')).toBeVisible()
    expect(quantity).toHaveValue(27)
    await user.clear(workers)
    expect(form.queryByText('Accepter')).toBeNull()
    await user.type(workers, '4')
    await click('IA · quantité prévue')
    await click('Accepter')
    expect(quantity).toHaveValue(18)
    await user.selectOptions(form.getByLabelText('Calcul du calendrier'), 'finish')
    await click('IA · fin prévue')
    await click('Accepter')
    expect(form.getByLabelText('Fin prévue')).toHaveValue('2027-01-05')
  })

  it('propose l’unité du catalogue dès la création et garde la saisie libre si le modèle échoue', async () => {
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site()} />,
      [
        http.post('/api/v1/ai/task', () =>
          HttpResponse.json(
            { error: { code: 'model_unavailable', message: 'Modèle indisponible.' } },
            { status: 503 },
          ),
        ),
        http.get('/api/v1/projects/p-1/estimates', () => HttpResponse.json([])),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Ajouter une tâche à Gros œuvre' }))
    await user.type(screen.getByLabelText('Nom'), 'Bétonnage')
    await user.click(screen.getByRole('button', { name: 'Plus d’options' }))
    await user.click(screen.getByRole('button', { name: 'IA · unité de mesure' }))
    const unit = screen.getByLabelText('Unité de mesure')
    expect(unit).toHaveValue('')
    await user.click(await screen.findByRole('button', { name: 'Accepter' }))
    expect(unit).toHaveValue('m³')
    await user.type(screen.getByLabelText('Quantité prévue'), '10')
    await user.click(screen.getByRole('button', { name: 'IA · durée' }))
    expect(await screen.findByText('Modèle indisponible.')).toBeVisible()
    expect(screen.getByLabelText('Durée (jours ouvrés)')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
  })

  it('préremplit la nouvelle tâche et conserve la proposition sur son identifiant après création', async () => {
    const calls: string[] = []
    const data = site()
    const name = 'Bétonnage des semelles'
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      [
        ...handlers(),
        http.post('/api/v1/projects/p-1/tasks', async ({ request }) => {
          calls.push('création')
          expect(await request.json()).toMatchObject({ name, stage_id: 's-1' })
          return HttpResponse.json(site({ tasks: [...data.tasks, task({ id: 'new', name })] }))
        }),
        http.post('/api/v1/projects/p-1/estimates', async ({ request }) => {
          calls.push('estimation')
          expect(await request.json()).toMatchObject({
            target_id: 'new',
            parameters: { task_type: 'T03', stage_code: 'E03', work_quantity: 19 },
          })
          return HttpResponse.json(estimate({ task_id: 'new', target_name: name }))
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Ajouter une tâche à Gros œuvre' }))
    await user.type(screen.getByLabelText('Nom'), name)
    await user.click(screen.getByRole('button', { name: 'Plus d’options' }))
    await user.type(screen.getByLabelText('Quantité prévue'), '19')
    await user.type(screen.getByLabelText('Unité de mesure'), 'm³')
    await user.click(screen.getByRole('button', { name: 'Estimation IA' }))
    expect(await screen.findByText('Durée avec cette équipe')).toBeVisible()
    expect(screen.queryByLabelText('Type de tâche du modèle')).not.toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Enregistrer et examiner' })
    expect(calls).toEqual([])
    await user.click(save)
    expect(await screen.findByRole('dialog', { name: 'Estimation · ' + name })).toBeVisible()
    expect(calls).toEqual(['création', 'estimation'])
  })

  it('génère, ajuste puis applique une estimation de tâche', async () => {
    const sent: unknown[] = []
    const applied: unknown[] = []
    const { user, dialog: form } = await openTask(site(), [
      ...handlers(),
      http.post('/api/v1/projects/p-1/estimates', async ({ request }) => {
        const body = (await request.json()) as { parameters: Record<string, string | number> }
        sent.push(body)
        return HttpResponse.json(estimate({ parameters: body.parameters }), {
          status: 201,
        })
      }),
      http.post('/api/v1/projects/p-1/estimates/e-1/apply', async ({ request }) => {
        applied.push(await request.json())
        return HttpResponse.json(site())
      }),
    ])

    expect(within(form).queryByLabelText('Ouvriers dans l’équipe')).not.toBeInTheDocument()
    expect(within(form).getByText('Durée avec cette équipe')).toBeVisible()
    expect(sent).toHaveLength(0)
    await user.click(within(form).getByRole('button', { name: 'Enregistrer et examiner' }))
    const dialog = await screen.findByRole('dialog', { name: 'Estimation · Bétonnage' })
    expect(sent[0]).toMatchObject({
      kind: 'task',
      target_id: 't-1',
      parameters: { task_type: 'T03', stage_code: 'E03', work_quantity: 27, workers: 6 },
    })
    expect(await screen.findByText('Résultat enregistré · 2 jours')).toBeInTheDocument()
    expect(screen.getByText(/Prévu actuellement : 100 kg/)).toBeInTheDocument()

    const comparison = within(dialog).getByRole('table', { name: 'Comparaison avec le planning actuel' })
    expect(within(comparison).getByRole('row', { name: 'Durée 3 j 2 j' })).toBeVisible()
    expect(within(comparison).getByRole('row', { name: 'Effectif 6 6' })).toBeVisible()
    const duration = within(dialog).getByLabelText('Durée retenue (jours ouvrés)')
    await user.clear(duration)
    await user.type(duration, '0')
    await user.click(within(dialog).getByRole('button', { name: 'Valider et appliquer les prévisions' }))
    expect(screen.getByText('Vérifiez la durée, les ouvriers et les quantités.')).toBeInTheDocument()

    await user.clear(duration)
    await user.type(duration, '2.5')
    expect(comparison).toBeVisible()
    await user.click(within(dialog).getByLabelText('Appliquer l’effectif'))
    expect(applied).toHaveLength(0)
    const material = within(dialog).getByLabelText('Retenir Ciment')
    await user.click(material)
    await user.click(material)
    await user.click(within(dialog).getByRole('button', { name: 'Valider et appliquer les prévisions' }))
    await waitFor(() =>
      expect(applied).toEqual([
        {
          duration_days: 2.5,
          planned_workers: null,
          materials: [{ code: 'cement', quantity: 350 }],
        },
      ]),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('renomme une étape sans déplacer les tâches ni appliquer la durée IA', async () => {
    const data = site()
    const changes: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      [
        ...handlers(),
        http.put('/api/v1/projects/p-1/stages/s-1', async ({ request }) => {
          changes.push(await request.json())
          return HttpResponse.json(data)
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier l’étape/ }))
    expect(form.queryByLabelText('Début')).toBeNull()
    expect(form.queryByLabelText('Durée (jours ouvrés)')).toBeNull()
    await user.click(form.getByRole('button', { name: 'IA · durée' }))
    expect(await form.findByText('Durée estimée de l’étape')).toBeVisible()
    expect(form.queryByRole('button', { name: 'Accepter' })).toBeNull()
    await user.type(form.getByLabelText('Nom de l’étape'), ' nord')
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(changes).toEqual([{ name: 'Gros œuvre nord' }]))
  })

  it('crée une étape avec son nom uniquement', async () => {
    const data = site()
    const sent: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      [
        ...handlers(),
        http.post('/api/v1/projects/p-1/stages', async ({ request }) => {
          sent.push(await request.json())
          return HttpResponse.json(data, { status: 201 })
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Nouvelle étape' }))
    const form = within(await screen.findByRole('dialog', { name: 'Nouvelle étape' }))
    expect(form.queryByLabelText('Position')).toBeNull()
    expect(form.queryByText('Organisation du chantier')).toBeNull()
    expect(form.queryByLabelText('Début')).toBeNull()
    expect(form.queryByLabelText('Durée (jours ouvrés)')).toBeNull()
    await user.type(form.getByLabelText('Nom de l’étape'), 'Finitions')
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(sent).toEqual([{ name: 'Finitions' }]))
  })

  it('permet de renommer une étape commencée sans saisir de calendrier', async () => {
    const data = site()
    data.tasks[0]!.actual_start_date = '2027-01-04'
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      handlers(),
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier l’étape/ }))
    expect(form.queryByLabelText('Début')).toBeNull()
    expect(form.queryByLabelText('Durée (jours ouvrés)')).toBeNull()
    expect(form.getByRole('button', { name: 'IA · durée' })).toBeDisabled()
    expect(form.getByLabelText('Nom de l’étape')).toBeEnabled()
  })

  it('sélectionne automatiquement une étape et affiche la comparaison sans application', async () => {
    const sent: unknown[] = []
    const previews = { task: [] as unknown[], stage: [] as unknown[] }
    const view = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site()} />,
      [
        ...handlers([], previews),
        http.post('/api/v1/projects/p-1/estimates', async ({ request }) => {
          const body = (await request.json()) as { parameters: ProjectEstimate['parameters'] }
          sent.push(body)
          return HttpResponse.json(
            estimate({
              kind: 'stage',
              task_id: null,
              target_name: 'Gros œuvre',
              parameters: body.parameters,
              result: STAGE_RESULT,
              model_version: 'ML04:abc',
            }),
            { status: 201 },
          )
        }),
      ],
    )
    const { user } = view
    await user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const dialog = await screen.findByRole('dialog', { name: /Modifier l’étape « Gros œuvre »/ })
    await user.click(within(dialog).getByRole('button', { name: 'IA · durée' }))
    expect(await within(dialog).findByText('Durée estimée de l’étape')).toBeVisible()
    expect(within(dialog).queryByLabelText('Surface bâtie totale (m²)')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Type d’étape du modèle')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Planning actuel')).toBeVisible()
    expect(within(dialog).getByText('4 jours')).toBeVisible()
    expect(sent).toHaveLength(0)
    expect(previews.stage).toEqual([
      {
        stage_code: 'E03',
        tasks: 1,
        quantity_m3: 27,
        quantity_m2: 0,
        quantity_kg: 0,
        quantity_m: 0,
        quantity_point: 0,
        surface_m2: 110,
        num_floors: 1,
        building_type: 'maison_individuelle',
        region: 'Analamanga',
        start_year: 2027,
        start_month: 1,
        average_workers: 6,
      },
    ])

    await user.click(await within(dialog).findByRole('button', { name: 'Enregistrer et examiner' }))
    await screen.findByRole('dialog', { name: 'Estimation · Gros œuvre' })
    expect(await screen.findByText('Durée estimée de l’étape')).toBeInTheDocument()
    expect(sent[0]).toMatchObject({
      kind: 'stage',
      target_id: 's-1',
      parameters: previews.stage[0],
    })
    expect(screen.getByText(/Pour comparer seulement/)).toBeInTheDocument()
    expect(screen.getByText(/Durée du planning de cette étape/)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Valider et appliquer les prévisions' }),
    ).not.toBeInTheDocument()
  })

  it('consulte une estimation appliquée et une proposition devenue obsolète', async () => {
    const started = site({
      tasks: [
        task({
          id: 't-1',
          name: 'Bétonnage',
          stage_id: 's-1',
          duration_days: 3,
          planned_workers: 6,
          progress: 20,
          status: 'en_cours',
        }),
      ],
    })
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={started} />,
      handlers([
        estimate({
          status: 'applied',
          applied_at: '2026-12-11T08:00:00Z',
          retained: { duration_days: 2.5, planned_workers: 6, materials: [] },
        }),
        estimate({ id: 'e-2', target_name: 'Bétonnage' }),
      ]),
    )

    await user.click(await screen.findByText('Historique des estimations (2)'))
    const buttons = await screen.findAllByRole('button', { name: 'Consulter l’estimation' })
    await user.click(buttons[0]!)
    expect(screen.getByText(/Valeurs retenues : 2.5 j/)).toBeInTheDocument()
    expect(screen.queryByText(/Lecture seule/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fermer la fenêtre' }))

    await user.click(buttons[1]!)
    expect(screen.getByText(/Lecture seule/)).toBeInTheDocument()
  })

  it.each([
    ['surface', site({ surface: 10 }), handlers(), 'Surface bâtie manquante ou hors plage (20 à 3 000 m²).'],
    [
      'région',
      site(),
      [http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand({ region: '' }))), ...handlers()],
      'Région du projet non renseignée.',
    ],
  ])('grise l’estimation d’une étape sans %s', async (_, data, extra, reason) => {
    const view = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      extra,
    )
    await view.user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await view.user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const dialog = await screen.findByRole('dialog', { name: /Modifier l’étape « Gros œuvre »/ })
    const button = within(dialog).getByRole('button', { name: 'IA · durée' })
    expect(await within(dialog).findByText(reason)).toBeVisible()
    expect(button).toBeDisabled()
  })

  it('grise l’estimation d’une étape vide', async () => {
    const view = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site({ tasks: [] })} />,
      handlers(),
    )
    await view.user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await view.user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const dialog = await screen.findByRole('dialog', {
      name: /Modifier l’étape « Gros œuvre »/,
    })
    const button = within(dialog).getByRole('button', { name: 'IA · durée' })
    expect(await within(dialog).findByText('Cette étape n’a pas de tâche à estimer.')).toBeVisible()
    expect(button).toBeDisabled()
  })

  it('grise l’estimation d’une étape de plus de cinq tâches', async () => {
    const many = site({
      tasks: Array.from({ length: 6 }, (_, index) =>
        task({ id: `t-${index}`, name: `Tâche ${index + 1}`, stage_id: 's-1' }),
      ),
    })
    const view = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={many} />,
      handlers(),
    )
    await view.user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await view.user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const dialog = await screen.findByRole('dialog', {
      name: /Modifier l’étape « Gros œuvre »/,
    })
    const button = within(dialog).getByRole('button', { name: 'IA · durée' })
    expect(await within(dialog).findByText('Le modèle ML04 couvre 1 à 5 tâches par étape.')).toBeVisible()
    expect(button).toBeDisabled()
  })

  it('grise l’estimation d’une étape quand ML04 manque', async () => {
    const view = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site()} />,
      [http.get('/api/v1/ai/catalog', () => HttpResponse.json(catalogWithout('ML04'))), ...handlers()],
    )
    await view.user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    await view.user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const dialog = await screen.findByRole('dialog', {
      name: /Modifier l’étape « Gros œuvre »/,
    })
    const button = within(dialog).getByRole('button', { name: 'IA · durée' })
    expect(await within(dialog).findByText('Modèle ML04 indisponible.')).toBeVisible()
    expect(button).toBeDisabled()
  })

  it('affiche un titre de repli quand la cible a disparu', async () => {
    renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <ProjectEstimateDialog project={site()} onClose={() => undefined} />,
      handlers(),
    )
    expect(await screen.findByRole('dialog', { name: 'Estimation · Élément supprimé' })).toBeVisible()
  })
})

describe('Outils d’estimation', () => {
  it('signale un modèle indisponible et l’absence de matériaux', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <TaskTool
        catalog={aiCatalog()}
        defaults={{}}
        onEdit={() => undefined}
        predict={() => Promise.reject(new ApiError(503, 'model_unavailable', 'Modèle indisponible.'))}
      />,
    )
    await user.selectOptions(screen.getByLabelText('Type de tâche du modèle'), 'T03')
    await user.click(screen.getByRole('button', { name: 'Estimer la tâche' }))
    expect(await screen.findByText('Modèle indisponible.')).toBeInTheDocument()

    rerender(
      <TaskTool
        catalog={aiCatalog()}
        defaults={{}}
        onEdit={() => undefined}
        predict={() => Promise.resolve({ ...TASK_RESULT, materials: null })}
      />,
    )
    await user.selectOptions(screen.getByLabelText('Type de tâche du modèle'), 'T03')
    await user.click(screen.getByRole('button', { name: 'Estimer la tâche' }))
    expect(await screen.findByText(/ne peuvent pas être estimés/)).toBeInTheDocument()
  })

  it('désactive les outils quand le modèle requis manque', () => {
    const { rerender } = render(
      <TaskTool
        catalog={catalogWithout('ML05')}
        defaults={{}}
        predict={() => Promise.resolve(TASK_RESULT)}
      />,
    )
    expect(screen.getByRole('button', { name: 'Estimer la tâche' })).toBeDisabled()
    expect(screen.getByText('Modèle ML05 indisponible : estimation impossible.')).toBeVisible()

    rerender(
      <StageTool
        catalog={catalogWithout('ML04')}
        defaults={{}}
        predict={() => Promise.resolve(STAGE_RESULT)}
      />,
    )
    expect(screen.getByRole('button', { name: 'Estimer l’étape' })).toBeDisabled()
    expect(screen.getByText('Modèle ML04 indisponible : estimation impossible.')).toBeVisible()
  })
})
