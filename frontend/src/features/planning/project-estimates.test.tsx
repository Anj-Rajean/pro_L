import { PlanningDialogs, type PlanningAction } from '../projects/PlanningDialogs'
import { TableView } from './TableView'
import { buildRows } from './model'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

import type { ProjectDetail } from '@/features/business/types'
import { ApiError } from '@/lib/api'
import type { AiStageResult, AiTaskResult } from '../ai/types'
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

import { StageTool, TaskTool } from './EstimateForms'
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
  await view.user.click(await screen.findByRole('button', { name: 'Modifier la tâche Bétonnage' }))
  const dialog = await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ })
  await view.user.click(within(dialog).getByRole('button', { name: 'Estimation IA' }))
  await within(dialog).findByText('Durée avec cette équipe')
  return { ...view, dialog }
}

describe('Estimations du planning', () => {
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
      },
    ])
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
    await user.click(await screen.findByRole('button', { name: 'Modifier la tâche Bétonnage' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier « Bétonnage »/ }))
    const click = async (name: string) => user.click(await form.findByRole('button', { name }))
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
    expect(screen.getByText('Vérifiez les durées, effectifs et quantités retenus.')).toBeInTheDocument()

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

  it('propose la fin précédente comme début et accepte la durée IA uniquement sur demande', async () => {
    const data = site()
    const current = { ...data.stages[0]!, position: 2 }
    data.stages = [{ id: 'before', name: 'Préparation', position: 1, progress: 100 }, current]
    data.tasks.push(task({ id: 'prior', stage_id: 'before', name: 'Terrain', end_date: '2027-02-05' }))
    const previews = { task: [] as unknown[], stage: [] as unknown[] }
    const changes: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      [
        ...handlers([], previews),
        http.post('/api/v1/projects/p-1/planning/preview-dates', async ({ request }) => {
          expect(await request.json()).toEqual({ start_date: '2027-02-05', duration_days: 4 })
          return HttpResponse.json({ start_date: '2027-02-05', end_date: '2027-02-10' })
        }),
        http.put('/api/v1/projects/p-1/stages/s-1', async ({ request }) => {
          changes.push(await request.json())
          return HttpResponse.json(data)
        }),
        http.post('/api/v1/projects/p-1/estimates', () =>
          HttpResponse.json(estimate({ kind: 'stage', task_id: null, result: STAGE_RESULT })),
        ),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier l’étape/ }))
    expect(form.getByLabelText('Début')).toHaveValue('2027-02-05')
    const duration = form.getByLabelText('Durée (jours ouvrés)')
    const ai = form.getByRole('button', { name: 'IA · durée' })
    await waitFor(() => expect(ai).toBeEnabled())
    await user.click(ai)
    await user.click(await form.findByRole('button', { name: 'Ignorer' }))
    expect(duration).toHaveValue(null)
    await user.click(ai)
    await user.click(await form.findByRole('button', { name: 'Accepter' }))
    expect(duration).toHaveValue(4)
    expect(await form.findByText('Fin prévue · 10 février 2027')).toBeVisible()
    expect(previews.stage[0]).toMatchObject({ start_month: 2 })
    expect(changes).toEqual([])
    await user.click(form.getByRole('button', { name: 'Enregistrer et examiner' }))
    await waitFor(() => expect(changes).toEqual([expect.objectContaining({ duration_days: 4 })]))
    await screen.findByRole('dialog', { name: /Estimation ·/ })
  })

  it('enregistre une nouvelle étape avec un début manuel et une durée en jours ouvrés', async () => {
    const sent: unknown[] = []
    const data = site()
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      [
        ...handlers(),
        http.post('/api/v1/projects/p-1/planning/preview-dates', async ({ request }) => {
          expect(await request.json()).toEqual({ start_date: '2027-02-05', duration_days: 2 })
          return HttpResponse.json({ start_date: '2027-02-05', end_date: '2027-02-08' })
        }),
        http.post('/api/v1/projects/p-1/stages', async ({ request }) => {
          sent.push(await request.json())
          return HttpResponse.json(data, { status: 201 })
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: 'Nouvelle étape' }))
    const form = within(await screen.findByRole('dialog', { name: 'Nouvelle étape' }))
    await user.type(form.getByLabelText('Nom de l’étape'), 'Finitions')
    const start = form.getByLabelText('Début')
    const initial = (start as HTMLInputElement).value
    fireEvent.change(start, { target: { value: '2027-02-05' } })
    await user.click(form.getByRole('button', { name: 'Revenir au début automatique' }))
    expect(start).toHaveValue(initial)
    fireEvent.change(start, { target: { value: '2027-02-05' } })
    await user.type(form.getByLabelText('Durée (jours ouvrés)'), '2')
    expect(await form.findByText('Fin prévue · 8 février 2027')).toBeVisible()
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() =>
      expect(sent).toEqual([{ name: 'Finitions', position: 2, start_date: '2027-02-05', duration_days: 2 }]),
    )
  })

  it('verrouille uniquement le calendrier d’une étape commencée', async () => {
    const data = site()
    data.tasks[0]!.actual_start_date = '2027-01-04'
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={data} />,
      handlers(),
    )
    await user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
    const form = within(await screen.findByRole('dialog', { name: /Modifier l’étape/ }))
    expect(form.getByLabelText('Début')).toHaveAttribute('readonly')
    expect(form.getByLabelText('Durée (jours ouvrés)')).toHaveAttribute('readonly')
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
    await user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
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
    expect(screen.getByText(/Cette durée sert à comparer le planning/)).toBeInTheDocument()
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
    expect(screen.queryByText(/Consultation uniquement/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fermer la fenêtre' }))

    await user.click(buttons[1]!)
    expect(screen.getByText(/Consultation uniquement/)).toBeInTheDocument()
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
    await view.user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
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
    await view.user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
    const dialog = await screen.findByRole('dialog', {
      name: /Modifier l’étape « Gros œuvre »/,
    })
    const button = within(dialog).getByRole('button', { name: 'IA · durée' })
    expect(await within(dialog).findByText('Étape sans tâche à estimer.')).toBeVisible()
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
    await view.user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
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
    await view.user.click(await screen.findByRole('button', { name: 'Modifier l’étape Gros œuvre' }))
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
    expect(await screen.findByText(/Pas d’estimation de matériaux/)).toBeInTheDocument()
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
