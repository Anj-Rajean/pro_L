import { render, screen, waitFor, within } from '@testing-library/react'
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

import { TaskTool } from './EstimateForms'
import {
  ProjectEstimateDialog,
  ProjectEstimatesSection,
  type EstimateTarget,
  type ProjectEstimate,
} from './ProjectEstimates'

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
  target_name: 'Fondations',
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
        name: 'Fondations',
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

const handlers = (estimates: ProjectEstimate[] = []) => [
  http.get('/api/v1/projects/p-1/estimates', () => HttpResponse.json(estimates)),
  http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
]

function Harness({ project: data }: { project: ProjectDetail }) {
  const [target, setTarget] = useState<EstimateTarget>()
  return (
    <>
      <ProjectEstimatesSection project={data} onOpen={setTarget} />
      {target ? (
        <ProjectEstimateDialog project={data} target={target} onClose={() => setTarget(undefined)} />
      ) : null}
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
  await view.user.selectOptions(await screen.findByLabelText('Tâche ou étape à estimer'), 'task:t-1')
  await view.user.click(screen.getByRole('button', { name: 'Estimer avec les modèles' }))
  const dialog = await screen.findByRole('dialog', { name: /Estimation · Fondations/ })
  await within(dialog).findByRole('heading', { name: 'Une tâche : main-d’œuvre et matériaux' })
  return { ...view, dialog }
}

describe('Estimations du planning', () => {
  it('réserve la section à l’ingénieur responsable ou aux lecteurs globaux', async () => {
    const first = renderAs(
      clientUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <ProjectEstimatesSection project={site()} onOpen={() => undefined} />,
      handlers(),
    )
    expect(screen.queryByText('Estimations des tâches et étapes')).not.toBeInTheDocument()
    first.unmount()

    renderAs(
      adminUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <ProjectEstimatesSection project={site()} onOpen={() => undefined} />,
      handlers(),
    )
    expect(await screen.findByText('Estimations des tâches et étapes')).toBeInTheDocument()
  })

  it('reprend le planning actuel avant les anciennes hypothèses et permet une correction', async () => {
    const { user, dialog } = await openTask(
      site(),
      handlers([
        estimate({ parameters: { task_type: 'T03', workers: 12, work_quantity: 90, stage_code: 'E02' } }),
      ]),
    )
    const quantity = within(dialog).getByLabelText('Quantité de travaux (m³)')
    expect(quantity).toHaveValue(27)
    expect(quantity).not.toBeVisible()
    expect(within(dialog).getByLabelText('Ouvriers dans l’équipe')).toHaveValue(6)
    expect(within(dialog).getByLabelText('Type d’étape du modèle')).toHaveValue('E03')
    await user.click(within(dialog).getByRole('button', { name: 'Vérifier et modifier les paramètres' }))
    expect(quantity).toBeVisible()
    await user.selectOptions(within(dialog).getByLabelText('Type de tâche du modèle'), 'T10')
    expect(within(dialog).getByLabelText('Quantité de travaux (points)')).toHaveValue(null)
  })

  it('génère, ajuste puis applique une estimation de tâche', async () => {
    const sent: unknown[] = []
    const applied: unknown[] = []
    const { user, dialog } = await openTask(site(), [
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

    expect(within(dialog).getByLabelText('Ouvriers dans l’équipe')).toHaveValue(6)
    await user.selectOptions(within(dialog).getByLabelText('Type de tâche du modèle'), 'T03')
    await user.click(within(dialog).getByRole('button', { name: 'Estimer la tâche' }))
    expect(await screen.findByText('Résultat enregistré · 2 jours')).toBeInTheDocument()
    expect(sent[0]).toMatchObject({ kind: 'task', target_id: 't-1', parameters: { work_quantity: 27 } })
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
    await user.click(within(dialog).getByLabelText('Appliquer l’effectif'))
    await user.click(within(dialog).getByRole('button', { name: 'Revoir les paramètres' }))
    expect(comparison).not.toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: /Revenir au résultat/ }))
    expect(duration).toBeVisible()
    expect(duration).toHaveValue(2.5)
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

  it('préremplit une étape et affiche la comparaison sans application', async () => {
    const sent: unknown[] = []
    const view = renderAs(
      engineerUser(),
      '/projets/p-1/planning',
      '/projets/:id/planning',
      <Harness project={site()} />,
      [
        ...handlers(),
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
    await user.selectOptions(await screen.findByLabelText('Tâche ou étape à estimer'), 'stage:s-1')
    await user.click(screen.getByRole('button', { name: 'Estimer avec les modèles' }))
    const dialog = await screen.findByRole('dialog', { name: /Estimation · Gros œuvre/ })
    await within(dialog).findByRole('heading', { name: 'Une étape : durée' })

    const surface = within(dialog).getByLabelText('Surface bâtie totale (m²)')
    expect(surface).toHaveValue(110)
    expect(surface).not.toBeVisible()
    expect(within(dialog).getByText(/Volume \(m³\) · 27/)).toBeVisible()
    expect(within(dialog).getByLabelText('Nombre de tâches de l’étape')).toHaveValue(1)
    expect(within(dialog).getByLabelText('Région')).toHaveValue('Analamanga')
    expect(within(dialog).getByLabelText('Année de démarrage')).toHaveValue(2027)
    expect(within(dialog).getByLabelText('Mois de démarrage')).toHaveValue('1')

    await user.selectOptions(within(dialog).getByLabelText('Type d’étape du modèle'), 'E02')
    await user.click(within(dialog).getByRole('button', { name: 'Estimer l’étape' }))
    expect(await screen.findByText('Durée estimée de l’étape')).toBeInTheDocument()
    expect(sent[0]).toMatchObject({ kind: 'stage', target_id: 's-1' })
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
          name: 'Fondations',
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
        estimate({ id: 'e-2', target_name: 'Fondations' }),
      ]),
    )

    expect(await screen.findByRole('heading', { name: 'Historique des estimations (2)' })).toBeVisible()
    const buttons = await screen.findAllByRole('button', { name: 'Consulter l’estimation' })
    await user.click(buttons[0]!)
    expect(screen.getByText(/Valeurs retenues : 2.5 j/)).toBeInTheDocument()
    expect(screen.queryByText(/Consultation uniquement/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fermer la fenêtre' }))

    await user.click(buttons[1]!)
    expect(screen.getByText(/Consultation uniquement/)).toBeInTheDocument()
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
})
