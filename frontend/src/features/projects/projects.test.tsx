import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Prediction, ProjectDetail } from '@/features/business/types'
import type { SessionUser } from '@/lib/types'
import {
  clientUser,
  demand,
  engineerUser,
  project,
  quote,
  renderAs,
  renderRoutesAs,
  task,
} from '@/test/business'

import { PlanningPage } from '../planning/PlanningPage'
import { BudgetPage } from './BudgetPage'
import { ProgressPage } from './ProgressPage'
import { HistoryPage } from './HistoryPage'
import { MaterialsPage } from './MaterialsPage'
import { PhotosPage } from './PhotosPage'
import { ProjectLayout } from './ProjectLayout'
import { ProjectOverviewPage } from './ProjectOverviewPage'
import { ProjectsPage } from './ProjectsPage'
import { ReceptionPage } from './ReceptionPage'
import { taskTree } from './taskTree'

const route = (detail: () => ProjectDetail, extra: Parameters<typeof renderAs>[4] = []) => [
  http.get('/api/v1/projects/p-1', () => HttpResponse.json(detail())),
  http.get('/api/v1/projects/p-1/photos', () => HttpResponse.json([])),
  ...extra,
  http.get('/api/v1/projects/p-1/critical-path', () =>
    HttpResponse.json({ missing: ['Murs'], total_days: null, start_date: null, end_date: null, tasks: [] }),
  ),
]

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() }),
  )
})
afterEach(() => vi.unstubAllGlobals())

/** Le projet et ses onglets, comme dans le routeur de l'application. */
const renderProject = (user: SessionUser, tab: string, handlers: RequestHandler[]) =>
  renderRoutesAs(
    user,
    `/projets/p-1${tab}`,
    [
      {
        path: '/projets/:id',
        element: <ProjectLayout />,
        children: [
          { index: true, element: <ProjectOverviewPage /> },
          { path: 'planning', element: <PlanningPage /> },
          { path: 'budget', element: <BudgetPage /> },
          { path: 'materiaux', element: <MaterialsPage /> },
          { path: 'photos', element: <PhotosPage /> },
          { path: 'suivi', element: <ProgressPage /> },
          { path: 'historique', element: <HistoryPage /> },
          { path: 'reception', element: <ReceptionPage /> },
        ],
      },
    ],
    handlers,
  )

describe('Arbre des tâches', () => {
  it('ordonne parents puis sous-tâches avec leur profondeur', () => {
    const tasks = [
      task({ id: 'b', name: 'B', position: 2 }),
      task({ id: 'a', name: 'A', position: 1 }),
      task({ id: 'a2', name: 'A2', parent_id: 'a', position: 2 }),
      task({ id: 'a1', name: 'A1', parent_id: 'a', position: 1 }),
      task({ id: 'x', name: 'Autre étape', stage_id: 's-2' }),
    ]
    expect(taskTree(tasks, 's-1').map((r) => `${r.task.name}:${r.depth}`)).toEqual([
      'A:0',
      'A1:1',
      'A2:1',
      'B:0',
    ])
  })
})

describe('Liste des projets', () => {
  it('propose la première demande quand la liste est vide', async () => {
    renderAs(clientUser(), '/projets', '/projets', <ProjectsPage />, [
      http.get('/api/v1/projects', () => HttpResponse.json([])),
      http.get('/api/v1/demands', () => HttpResponse.json([])),
    ])
    expect(await screen.findByRole('link', { name: 'Faire une demande' })).toHaveAttribute(
      'href',
      '/demandes/nouvelle',
    )
  })

  it('affiche l’avancement et un lien vers les demandes existantes', async () => {
    renderAs(clientUser(), '/projets', '/projets', <ProjectsPage />, [
      http.get('/api/v1/demands', () => HttpResponse.json([demand()])),
      http.get('/api/v1/projects', () => HttpResponse.json([project({ progress: 42 })])),
    ])
    expect(await screen.findByRole('progressbar', { name: 'Avancement de Maison à Ivato' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    )
    expect(await screen.findByRole('link', { name: 'Voir mes demandes' })).toHaveAttribute(
      'href',
      '/demandes',
    )
    expect(screen.getByText('Hery Rabe')).toBeInTheDocument()
  })

  it('filtre par statut et signale les retards', async () => {
    const { user } = renderAs(clientUser(), '/projets', '/projets', <ProjectsPage />, [
      http.get('/api/v1/demands', () => HttpResponse.json([])),
      http.get('/api/v1/projects', () =>
        HttpResponse.json([
          project({ status: 'en_cours', late_tasks: 2 }),
          project({ id: 'p-2', name: 'Maison à Itaosy', status: 'cloture' }),
        ]),
      ),
    ])
    expect(await screen.findByText(/2 échéances dépassées/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Terminés' }))
    expect(screen.queryByText('Maison à Ivato')).not.toBeInTheDocument()
    expect(screen.getByText('Maison à Itaosy')).toBeInTheDocument()
  })
})

describe('Projet — client', () => {
  it('consulte sans gérer, puis valide la réception', async () => {
    let current = project({
      status: 'termine',
      progress: 100,
      can_receive: true,
      handover: {
        revision: 5,
        version: 1,
        manage: false,
        owner: true,
        reserves: [],
        history: [],
        prepared_at: '2027-06-01T07:00:00Z',
        delivery: {
          at: '2027-06-01T08:00:00Z',
          recipient: 'Client',
          place: 'Maison',
          keys: 2,
          equipment: 'Aucun',
        },
        acknowledged_at: '2027-06-01T08:01:00Z',
      },
    })
    let body: Record<string, unknown> = {}
    const { user } = renderProject(
      clientUser(),
      '',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/reception', async ({ request }) => {
            body = (await request.json()) as Record<string, unknown>
            current = {
              ...current,
              status: 'receptionne',
              can_receive: false,
              reception_validated_at: '2027-06-01T08:00:00Z',
            }
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    expect(await screen.findByText('Travaux achevés')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Démarrer les travaux' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Dépendances/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Réceptionner les travaux' }))
    await user.click(screen.getByRole('button', { name: 'Accepter le dossier version 1' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Remarque/), 'RAS')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByText('Décision enregistrée.')).toBeInTheDocument()
    expect(screen.getByText(/Remise confirmée par le client/)).toBeInTheDocument()
    expect(body).toEqual({ accepted: true, version: 1, note: 'RAS' })
    expect(screen.queryByRole('button', { name: 'Clôturer le projet' })).not.toBeInTheDocument()
  })

  it('voit l’historique d’avancement d’une tâche', async () => {
    const { user } = renderAs(
      clientUser(),
      '/projets/p-1/planning?vue=tableau',
      '/projets/:id/planning',
      <PlanningPage />,
      route(
        () => project({ status: 'en_cours' }),
        [
          http.get('/api/v1/tasks/t-1/history', () =>
            HttpResponse.json([
              {
                id: 'h1',
                previous_progress: 0,
                progress: 40,
                observation: 'Fouilles faites',
                author_name: 'Hery Rabe',
                created_at: '2027-01-05T08:00:00Z',
              },
            ]),
          ),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Fondations' }))
    await user.click(screen.getByRole('button', { name: 'Historique' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Fouilles faites')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('En %')).not.toBeInTheDocument()
  })

  it('sépare l’estimation, le devis et les matériaux, sans inventer de montant', async () => {
    renderProject(
      clientUser(),
      '/budget',
      route(
        () => project(),
        [
          http.get('/api/v1/simulations', () => HttpResponse.json([])),
          http.get('/api/v1/quotes/q-1', () => HttpResponse.json(quote())),
        ],
      ),
    )
    expect(await screen.findByText('Autres prestations')).toBeInTheDocument()
    // Aucun matériau saisi : pas de ligne vide.
    expect(screen.queryByText('Matériaux prévus')).not.toBeInTheDocument()
    expect(screen.queryByText('Matériaux utilisés')).not.toBeInTheDocument()
    expect(screen.queryByText('Estimation de départ')).not.toBeInTheDocument()
    expect(screen.getByText(/IOLTY n’enregistre pas les paiements/)).toBeInTheDocument()
  })

  it('filtre l’historique du projet', async () => {
    const event = { detail: null, author_name: 'Hery Rabe', created_at: '2027-01-05T08:00:00Z' }
    const { user } = renderProject(
      clientUser(),
      '/historique',
      route(
        () => project(),
        [
          http.get('/api/v1/projects/p-1/history', () =>
            HttpResponse.json([
              { ...event, id: 'e-1', kind: 'photo', title: 'Photo ajoutée' },
              { ...event, id: 'e-2', kind: 'projet', title: 'Projet créé' },
            ]),
          ),
        ],
      ),
    )
    expect(await screen.findByText('Projet créé')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Type d’événement'), 'photo')
    expect(screen.queryByText('Projet créé')).not.toBeInTheDocument()
    expect(screen.getByText('Photo ajoutée')).toBeInTheDocument()
  })
})

describe('Projet — ingénieur', () => {
  it('présente l’ingénieur responsable au client, pas à l’ingénieur lui-même', async () => {
    const current = project({ can_manage: true })
    const engineerView = renderProject(
      engineerUser(),
      '',
      route(() => current),
    )
    await screen.findByRole('heading', { name: 'La maison' })
    expect(screen.queryByText('Ingénieur responsable')).not.toBeInTheDocument()
    engineerView.unmount()

    renderProject(
      clientUser(),
      '',
      route(() => project({ can_manage: false })),
    )
    // Une seule fois, sous le titre : le nom ouvre les coordonnées.
    const { engineer } = project()
    expect(
      await screen.findAllByRole('button', {
        name: new RegExp(`${engineer.first_name} ${engineer.last_name}`),
      }),
    ).toHaveLength(1)
    expect(screen.queryByText('Ingénieur responsable')).not.toBeInTheDocument()
  })

  it('démarre les travaux ; les tâches et les matériaux sont dans la planification', async () => {
    let current = project({ can_manage: true })
    const { user } = renderProject(
      engineerUser(),
      '',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/transition', () => {
            current = { ...current, status: 'en_cours' }
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Démarrer les travaux' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByText('Statut du projet mis à jour.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Planning' })).toHaveAttribute('href', '/projets/p-1/planning')
    expect(screen.queryByRole('progressbar', { name: 'Avancement de Fondations' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ajouter un matériau' })).not.toBeInTheDocument()
  })

  it('saisit un avancement borné', async () => {
    let current = project({ can_manage: true, status: 'en_cours' })
    const progressBodies: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning?vue=tableau',
      '/projets/:id/planning',
      <PlanningPage />,
      route(
        () => current,
        [
          http.get('/api/v1/tasks/t-1/history', () => HttpResponse.json([])),
          http.post('/api/v1/tasks/t-1/progress', async ({ request }) => {
            progressBodies.push(await request.json())
            current = { ...current, progress: 60, tasks: [task({ progress: 60, status: 'en_cours' })] }
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Fondations' }))
    await user.click(screen.getByRole('button', { name: 'Mettre à jour l’avancement' }))
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('En %')
    await user.clear(input)
    await user.type(input, '150')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(
      await within(dialog).findByText('L’avancement doit être compris entre 0 et 100 %.'),
    ).toBeInTheDocument()
    await user.clear(input)
    await user.type(input, '60')
    await user.type(within(dialog).getByLabelText('Observation'), 'Semelles coulées')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Avancement enregistré.')).toBeInTheDocument()
    expect(progressBodies).toEqual([{ progress: 60, observation: 'Semelles coulées' }])
    expect(screen.getByRole('row', { name: /Fondations.*60/ })).toBeInTheDocument()
  })

  it('affiche le refus d’une dépendance circulaire', async () => {
    const current = project({
      can_manage: true,
      tasks: [task(), task({ id: 't-2', name: 'Murs', position: 2, depends_on: ['t-1'] })],
    })
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning?vue=tableau',
      '/projets/:id/planning',
      <PlanningPage />,
      route(
        () => current,
        [
          http.put('/api/v1/tasks/t-1/dependencies', () =>
            HttpResponse.json(
              {
                error: {
                  code: 'circular_dependency',
                  message: 'Dépendance circulaire : « Murs » dépend déjà de « Fondations ».',
                  fields: [],
                },
              },
              { status: 409 },
            ),
          ),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Fondations' }))
    await user.click(screen.getByRole('button', { name: 'Dépendances' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByLabelText('Murs'))
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findByText(/Dépendance circulaire/)).toBeInTheDocument()
  })

  it('ajoute une étape et une sous-tâche', async () => {
    let current = project({ can_manage: true })
    const bodies: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1/planning?vue=tableau',
      '/projets/:id/planning',
      <PlanningPage />,
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/stages', async ({ request }) => {
            bodies.push(await request.json())
            current = {
              ...current,
              stages: [...current.stages, { id: 's-2', name: 'Finitions', position: 2, progress: 0 }],
            }
            return HttpResponse.json(current, { status: 201 })
          }),
          http.post('/api/v1/projects/p-1/planning/preview-dates', async ({ request }) => {
            expect(await request.json()).toEqual({ start_date: '2027-02-04', duration_days: 3 })
            return HttpResponse.json({ start_date: '2027-02-04', end_date: '2027-02-08' })
          }),
          http.post('/api/v1/projects/p-1/tasks', async ({ request }) => {
            bodies.push(await request.json())
            current = {
              ...current,
              tasks: [...current.tasks, task({ id: 't-3', name: 'Semelles', parent_id: 't-1' })],
            }
            return HttpResponse.json(current, { status: 201 })
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Nouvelle étape' }))
    let dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Nom de l’étape'), 'Finitions')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('rowheader', { name: /2\. Finitions/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouvelle tâche' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Ajouter une tâche à Finitions' }))
    const creation = await screen.findByRole('dialog', { name: 'Nouvelle tâche dans « Finitions »' })
    for (const label of [
      'Étape',
      'Tâche parente',
      'Fin',
      'Nature de la tâche',
      'Position dans le groupe',
      'Quantité cible',
      'Unité',
    ]) {
      expect(within(creation).queryByLabelText(label)).toBeNull()
    }
    await user.click(within(creation).getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une sous-tâche à Fondations' }))
    dialog = await screen.findByRole('dialog', { name: /Sous-tâche de « Fondations »/ })
    await user.type(within(dialog).getByLabelText('Nom'), 'Semelles')
    expect(within(dialog).queryByLabelText('Étape')).toBeNull()
    expect(within(dialog).queryByLabelText('Tâche parente')).toBeNull()
    expect(within(dialog).getByLabelText('Début')).toHaveValue('2027-01-04')
    await user.click(within(dialog).getByRole('button', { name: 'Plus d’options' }))
    await user.clear(within(dialog).getByLabelText('Début'))
    await user.type(within(dialog).getByLabelText('Début'), '2027-02-04')
    expect(within(dialog).getByText('Fin prévue · À planifier')).toBeVisible()
    const duration = within(dialog).getByLabelText('Durée (jours ouvrés)')
    await user.type(duration, '-1')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findByText('0 au minimum (jalon).')).toBeInTheDocument()
    await user.clear(duration)
    await user.type(duration, '3')
    expect(await within(dialog).findByText('Fin prévue · 8 février 2027')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Semelles' })).toBeInTheDocument()
    for (const key of ['work_kind', 'position', 'target_quantity', 'unit', 'end_date'])
      expect(bodies[1]).not.toHaveProperty(key)
    expect(bodies).toEqual([
      { name: 'Finitions' },
      expect.objectContaining({
        name: 'Semelles',
        parent_id: 't-1',
        stage_id: 's-1',
        start_date: '2027-02-04',
        duration_days: 3,
        planned_workers: null,
      }),
    ])
  })

  it('préserve les données de suivi et les dates lors d’un renommage', async () => {
    const original = task({ work_kind: 'prior_study', target_quantity: 20, unit: 'm²', duration_days: 2 })
    const data = project({ can_manage: true, tasks: [original] })
    const sent: unknown[] = []
    const { user } = renderProject(
      engineerUser(),
      '/planning',
      route(
        () => data,
        [
          http.put('/api/v1/tasks/t-1', async ({ request }) => {
            sent.push(await request.json())
            return HttpResponse.json(data)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Fondations' }))
    const sheet = await screen.findByRole('dialog', { name: 'Fondations' })
    expect(within(sheet).queryByRole('button', { name: /Ajouter une sous-tâche/ })).toBeNull()
    await user.click(within(sheet).getByRole('button', { name: 'Modifier' }))
    const dialog = await screen.findByRole('dialog', { name: 'Modifier « Fondations »' })
    expect(within(dialog).getByText('Fin prévue · 20 janvier 2027')).toBeVisible()
    for (const label of ['Fin', 'Nature de la tâche', 'Position dans le groupe', 'Quantité cible', 'Unité'])
      expect(within(dialog).queryByLabelText(label)).toBeNull()
    await user.type(within(dialog).getByLabelText('Nom'), ' nord')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ name: 'Fondations nord', stage_id: 's-1', parent_id: null })
    for (const key of [
      'work_kind',
      'position',
      'target_quantity',
      'unit',
      'start_date',
      'end_date',
      'duration_days',
    ])
      expect(sent[0]).not.toHaveProperty(key)
  })

  it('examine et applique une proposition de planning (RG15)', async () => {
    const prediction: Prediction = {
      id: 'pred-1',
      method: 'regles',
      model_version: null,
      cost: 99_000_000,
      duration_months: 4.5,
      resources: {
        total_days: 135,
        workers: 6,
        stages: [{ name: 'Fondations', parallel: false, tasks: [{ name: 'Fouilles', days: 6, workers: 7 }] }],
        materials: [],
      },
      status: 'proposee',
      review_note: null,
      reviewed_at: null,
      created_at: '2026-12-05T08:00:00Z',
    }
    let current = project({ can_manage: true, tasks: [], predictions: [] })
    const reviews: unknown[] = []
    const { user } = renderProject(
      engineerUser(),
      '/planning',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/planning/propose', () => {
            current = { ...current, predictions: [prediction] }
            return HttpResponse.json(current)
          }),
          http.post('/api/v1/projects/p-1/predictions/pred-1/review', async ({ request }) => {
            reviews.push(await request.json())
            current = {
              ...current,
              predictions: [{ ...prediction, status: 'validee' }],
              tasks: [task({ name: 'Fouilles' })],
            }
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Proposer un planning' }))
    await user.click(await screen.findByRole('button', { name: 'Générer le planning' }))
    expect(await screen.findByText('À valider')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Examiner' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/Créer les étapes, les tâches/)).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))
    expect(await screen.findByText('Planning validé et appliqué.')).toBeInTheDocument()
    expect(reviews).toEqual([{ decision: 'valider', apply: true, note: null }])
  })

  it('ajoute un matériau et signale le dépassement', async () => {
    let current = project({ can_manage: true })
    const { user } = renderProject(
      engineerUser(),
      '/planning?vue=materiaux',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/materials', async ({ request }) => {
            const b = (await request.json()) as {
              name: string
              unit: string
              planned_quantity: number
              used_quantity: number
              unit_price: number
            }
            current = {
              ...current,
              budget: 1_000_000,
              materials_planned_cost: b.planned_quantity * b.unit_price,
              materials: [
                {
                  id: 'm-1',
                  task_id: null,
                  note: null,
                  ...b,
                  planned_cost: b.planned_quantity * b.unit_price,
                  used_cost: b.used_quantity * b.unit_price,
                },
              ],
            }
            return HttpResponse.json(current, { status: 201 })
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Ajouter un matériau' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Matériau'), 'Ciment')
    await user.type(within(dialog).getByLabelText('Unité'), 'sac')
    expect(within(dialog).queryByLabelText('Quantité utilisée')).not.toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Quantité prévue'), '110')
    await user.clear(within(dialog).getByLabelText(/Prix unitaire/))
    await user.type(within(dialog).getByLabelText(/Prix unitaire/), '38000')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Les matériaux coûtent plus que le budget du projet.')).toBeInTheDocument()
    expect(current.materials[0]?.used_quantity).toBe(0)
    expect(screen.getByRole('cell', { name: /Ciment/ })).toBeInTheDocument()
  })

  it('clôture après réception (RG17)', async () => {
    let current = project({
      status: 'receptionne',
      can_close: true,
      handover: {
        revision: 6,
        version: 1,
        manage: true,
        owner: false,
        reserves: [],
        history: [],
        pdf_error: true,
      },
      reception_validated_at: '2027-06-01T08:00:00Z',
    })
    const { user } = renderProject(
      engineerUser(),
      '',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/close', () => {
            current = { ...current, status: 'cloture', can_close: false, closed_at: '2027-06-02T08:00:00Z' }
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('link', { name: 'Clôturer le projet' }))
    await user.click(screen.getByRole('button', { name: 'Relancer la génération' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByText('Décision enregistrée.')).toBeInTheDocument()
    expect(screen.getByText(/Projet clôturé le/)).toBeInTheDocument()
  })

  it('rouvre un chantier déclaré achevé', async () => {
    let action = ''
    let current = project({ status: 'termine', can_reopen: true })
    const { user } = renderProject(
      engineerUser(),
      '',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/transition', async ({ request }) => {
            action = ((await request.json()) as { action: string }).action
            current = project({ status: 'en_cours', can_manage: true })
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Autres actions du projet' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rouvrir les travaux' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByRole('button', { name: 'Mettre à jour l’avancement' })).toBeInTheDocument()
    expect(action).toBe('rouvrir')
  })

  it('ouvre directement la saisie de l’avancement', async () => {
    const current = project({
      status: 'en_cours',
      can_manage: true,
      progress: 10,
      tasks: [
        task({ name: 'Dalle', status: 'en_cours', progress: 20 }),
        task({ id: 't-2', name: 'Murs' }),
        task({ id: 't-3', name: 'Toit', status: 'bloquee' }),
      ],
    })
    const { user } = renderProject(
      engineerUser(),
      '',
      route(() => current, [http.get('/api/v1/tasks/:id/history', () => HttpResponse.json([]))]),
    )
    await user.click(await screen.findByRole('button', { name: 'Mettre à jour l’avancement' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Mettre à jour l’avancement' }))
    expect(picker.queryByRole('button', { name: /Toit/ })).toBeNull()
    await user.click(picker.getByRole('button', { name: /Dalle/ }))
    expect(await screen.findByRole('dialog', { name: 'Avancement — Dalle' })).toBeVisible()
  })

  it('regroupe les pages en six rubriques', async () => {
    renderProject(
      engineerUser(),
      '/photos',
      route(() => project({ can_manage: true })),
    )
    const tabs = within(await screen.findByRole('navigation', { name: 'Rubriques du projet' }))
    expect(tabs.getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Vue générale',
      'Planning',
      'Suivi',
      'Ressources',
      'Finances',
      'Documents',
    ])
    expect(tabs.getByRole('link', { name: 'Suivi' })).toHaveAttribute('aria-current', 'page')
    const pages = within(screen.getByRole('navigation', { name: 'Pages de la rubrique Suivi' }))
    expect(pages.getByRole('link', { name: 'Photos' })).toHaveAttribute('aria-current', 'page')
  })

  it('ouvre la liste des raccourcis avec la touche ?, limitée aux pages accessibles', async () => {
    const { user } = renderProject(
      clientUser(),
      '/photos',
      route(() => project({ can_manage: false })),
    )
    await screen.findByRole('button', { name: 'Raccourcis clavier' })
    await user.keyboard('?')
    const help = within(await screen.findByRole('dialog', { name: 'Raccourcis clavier' }))
    expect(help.getByText('Réception')).toBeInTheDocument()
    expect(help.queryByText('Finances')).not.toBeInTheDocument()
  })

  it('dit au client où en est le projet, sans lui donner la tâche de l’ingénieur', async () => {
    renderProject(
      clientUser(),
      '',
      route(() => project({ status: 'planifie', can_manage: false, tasks: [] })),
    )
    expect(await screen.findByText('L’ingénieur prépare le planning')).toBeInTheDocument()
    expect(screen.queryByText('Faire le planning')).not.toBeInTheDocument()
    expect(screen.queryByText('Prochaine action')).not.toBeInTheDocument()
  })

  it('masque les compteurs à zéro et ne répète pas l’action principale', async () => {
    renderProject(
      engineerUser(),
      '',
      route(() =>
        project({ status: 'planifie', can_manage: true, tasks: [], late_tasks: 0, handover: undefined }),
      ),
    )
    expect(await screen.findByRole('link', { name: 'Établir le planning' })).toBeInTheDocument()
    expect(screen.queryByText('Prochaine action')).not.toBeInTheDocument()
    expect(screen.queryByText('Échéances dépassées')).not.toBeInTheDocument()
    expect(screen.queryByText('Tâches terminées')).not.toBeInTheDocument()
    expect(screen.queryByText('Réserves à vérifier')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Devis accepté' })).toHaveLength(1)
  })

  it('liste les tâches incomplètes avant le démarrage', async () => {
    const current = project({
      can_manage: true,
      tasks: [
        task({ name: 'Dalle', duration_days: null }),
        task({ id: 't-2', name: 'Murs', start_date: '2027-01-04', duration_days: 3 }),
        task({ id: 't-3', name: 'Ancienne', duration_days: null, archive_reason: 'Avenant' }),
      ],
    })
    const { user } = renderProject(
      engineerUser(),
      '',
      route(() => current),
    )
    await user.click(await screen.findByRole('button', { name: 'Démarrer les travaux' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('Planning incomplet (1)')).toBeVisible()
    expect(dialog.getByText(/Dalle · .*sans durée/)).toBeVisible()
    expect(dialog.queryByText(/Ancienne/)).toBeNull()
  })

  it('propose un recalcul à la reprise, sans le lancer', async () => {
    let current = project({ status: 'suspendu', can_manage: true })
    let recalculated = 0
    const { user } = renderProject(
      engineerUser(),
      '',
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/transition', () => {
            current = project({ status: 'en_cours', can_manage: true })
            return HttpResponse.json(current)
          }),
          http.post('/api/v1/projects/p-1/planning/recalculate', () => {
            recalculated += 1
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Reprendre les travaux' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer' }))
    const offer = within(
      await screen.findByRole('dialog', { name: 'Travaux repris. Recalculer le planning ?' }),
    )
    expect(recalculated).toBe(0)
    await user.click(offer.getByRole('button', { name: 'Garder les dates' }))
    expect(recalculated).toBe(0)
  })

  it('montre le chemin critique, ou les durées manquantes', async () => {
    const critical = (name: string, start: number, days: number, float: number) => ({
      id: name,
      name,
      duration_days: days,
      early_start: start,
      early_finish: start + days,
      late_start: start + float,
      late_finish: start + days + float,
      total_float: float,
      critical: float === 0,
      start_date: '2027-01-04',
      end_date: '2027-01-08',
    })
    const view = renderAs(
      clientUser(),
      '/projets/p-1/planning?vue=tableau',
      '/projets/:id/planning',
      <PlanningPage />,
      route(() => project()),
    )
    expect(await screen.findByText('Durée à renseigner pour 1 tâche(s) : Murs.')).toBeInTheDocument()
    view.unmount()
    renderAs(
      clientUser(),
      '/projets/p-1/planning?vue=tableau',
      '/projets/:id/planning',
      <PlanningPage />,
      route(
        () => project({ tasks: [task({ id: 'C', name: 'C' }), task({ id: 'D', name: 'D', position: 2 })] }),
        [
          http.get('/api/v1/projects/p-1/critical-path', () =>
            HttpResponse.json({
              missing: [],
              total_days: 19,
              start_date: '2027-01-04',
              end_date: '2027-01-28',
              tasks: [critical('C', 8, 8, 0), critical('D', 8, 4, 4)],
            }),
          ),
        ],
      ),
    )
    expect(await screen.findByText('19 j ouvrés')).toBeInTheDocument()
    const critique = screen.getByRole('row', { name: /^C / })
    expect(critique).toHaveTextContent('Critique')
    const libre = screen.getByRole('row', { name: /^D / })
    expect(libre).toHaveTextContent('4 j')
    expect(libre).not.toHaveTextContent('Critique')
  })

  it('affiche les photos protégées', async () => {
    const current = project({ can_manage: true })
    let auth: string | null = null
    const { user } = renderProject(engineerUser(), '/photos', [
      http.get('/api/v1/projects/p-1', () => HttpResponse.json(current)),
      http.get('/api/v1/projects/p-1/photos', () =>
        HttpResponse.json([
          { id: 'ph-1', task_id: 't-1', caption: 'Coulage', created_at: '2027-01-05T08:00:00Z' },
        ]),
      ),
      http.get('/api/v1/projects/p-1/photos/ph-1/file', ({ request }) => {
        auth = request.headers.get('Authorization')
        return new HttpResponse(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/webp' } })
      }),
    ])
    expect(await screen.findByRole('img', { name: 'Coulage' })).toHaveAttribute('src', 'blob:photo')
    expect(auth).toBe('Bearer jeton-acces')
    await user.click(screen.getByRole('button', { name: 'Agrandir : Coulage' }))
    const dialog = await screen.findByRole('dialog', { name: 'Coulage' })
    expect(within(dialog).getByRole('button', { name: 'Suivante' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Télécharger' })).toBeEnabled()
  })
})

describe('Dates et consultation du projet', () => {
  it('exige le choix du report et transmet le choix explicite', async () => {
    let body: Record<string, unknown> = {}
    const current = project({ can_manage: true, can_edit_dates: true })
    const { user } = renderProject(
      engineerUser(),
      '',
      route(
        () => current,
        [
          http.put('/api/v1/projects/p-1', async ({ request }) => {
            body = (await request.json()) as Record<string, unknown>
            return HttpResponse.json({ ...current, start_date: body.start_date })
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Autres actions du projet' }))
    await user.click(screen.getByRole('menuitem', { name: 'Paramètres du projet' }))
    const dialog = await screen.findByRole('dialog')
    await user.clear(within(dialog).getByLabelText('Début des travaux'))
    await user.type(within(dialog).getByLabelText('Début des travaux'), '2027-01-11')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(
      await within(dialog).findByText('Dites si les tâches gardent leurs dates ou se décalent.'),
    ).toBeInTheDocument()
    expect(body).toEqual({})
    await user.selectOptions(within(dialog).getByLabelText('Planning existant'), 'shift')
    expect(within(dialog).getByLabelText('Fin prévisionnelle')).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(body).toMatchObject({ start_date: '2027-01-11', planning_action: 'shift' }))
  })

  it('montre le motif d’annulation et conserve la navigation sans action de gestion', async () => {
    renderProject(
      engineerUser(),
      '',
      route(() =>
        project({
          status: 'annule',
          can_manage: false,
          can_reopen: false,
          cancellation_reason: 'Financement interrompu',
          cancelled_at: '2026-12-14T08:00:00Z',
        }),
      ),
    )
    expect(await screen.findByText('Financement interrompu')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Rubriques du projet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Finances' })).toHaveAttribute('href', '/projets/p-1/budget')
    expect(screen.getAllByRole('link', { name: 'Documents' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Paramètres du projet' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Autres actions du projet' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Devis accepté' }).length).toBeGreaterThan(0)
  })
})

describe('Suivi du chantier', () => {
  const point = { day: '2026-01-15', planned: 60, actual: 40, gap: -20 }
  const report = http.get('/api/v1/projects/p-1/progress-report', () =>
    HttpResponse.json({
      summary: point,
      curve: [{ ...point, day: '2026-01-14', actual: 20 }, point],
      tasks: [
        { ...point, id: 't-1', name: 'Fondations', delay: 'Pluie', late: false },
        { ...point, id: 't-2', name: 'Charpente', late: false },
      ],
    }),
  )
  it('filtre les incidents par tâche et par journée à Madagascar', async () => {
    const incident = {
      kind: 'avancement',
      incident: true,
      task_id: 't-1',
      created_at: '2026-01-14T21:15:00Z',
      author_name: 'Hery',
      detail: 'Pluie',
    }
    renderProject(
      clientUser(),
      '/historique?type=incident&tache=t-1&jour=2026-01-15',
      route(
        () => project(),
        [
          http.get('/api/v1/projects/p-1/history', () =>
            HttpResponse.json([
              { ...incident, id: '1', title: 'Retard de fondations' },
              { ...incident, id: '2', title: 'Autre tâche', task_id: 't-2' },
              { ...incident, id: '3', title: 'Veille', created_at: '2026-01-14T20:45:00Z' },
              { ...incident, id: '4', title: 'Relevé ordinaire', incident: false },
            ]),
          ),
        ],
      ),
    )
    expect(await screen.findByText('Retard de fondations')).toBeVisible()
    expect(screen.queryByText('Autre tâche')).not.toBeInTheDocument()
    expect(screen.queryByText('Veille')).not.toBeInTheDocument()
    expect(screen.queryByText('Relevé ordinaire')).not.toBeInTheDocument()
  })
  it('montre les écarts au client en lecture seule et filtre les retards', async () => {
    const { user } = renderProject(
      clientUser(),
      '/suivi',
      route(() => project({ status: 'en_cours' }), [report]),
    )
    expect(await screen.findByText('Retard · Pluie')).toBeVisible()
    expect(screen.getByText('Écart -20 pts')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Télécharger le rapport PDF' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /^Mettre à jour l’avancement/ })).not.toBeInTheDocument()
    expect(screen.getByText('Charpente')).toBeVisible()
    await user.click(screen.getByLabelText('Retards et blocages uniquement'))
    expect(screen.queryByText('Charpente')).not.toBeInTheDocument()
    expect(screen.getByText('Fondations')).toBeVisible()
  })
  it('signale un retard avec motif sans modifier le pourcentage', async () => {
    const detail = project({
      status: 'en_cours',
      can_manage: true,
      tasks: [task({ id: 't-1', progress: 40, status: 'en_cours' })],
    })
    let sent: unknown
    const { user } = renderProject(
      engineerUser(),
      '/suivi',
      route(
        () => detail,
        [
          report,
          http.get('/api/v1/tasks/t-1/history', () => HttpResponse.json([])),
          http.post('/api/v1/tasks/t-1/progress', async ({ request }) => {
            sent = await request.json()
            return HttpResponse.json(detail)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Mettre à jour l’avancement de Fondations' }))
    const dialog = within(await screen.findByRole('dialog'))
    await user.click(await dialog.findByLabelText(/Signaler un retard sans/))
    await user.type(dialog.getByLabelText('Motif du retard'), 'Pluie')
    await user.click(dialog.getByRole('button', { name: /Enregistrer/ }))
    await waitFor(() => expect(sent).toMatchObject({ progress: 40, delay: true, observation: 'Pluie' }))
  })
})
