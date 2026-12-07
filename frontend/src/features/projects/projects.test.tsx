import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Prediction, ProjectDetail } from '@/features/business/types'
import { clientUser, engineerUser, project, renderAs, task } from '@/test/business'

import { ProjectDetailPage } from './ProjectDetailPage'
import { ProjectsPage } from './ProjectsPage'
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
  it('affiche l’avancement', async () => {
    renderAs(clientUser(), '/projets', '/projets', <ProjectsPage />, [
      http.get('/api/v1/projects', () => HttpResponse.json([project({ progress: 42 })])),
    ])
    expect(await screen.findByRole('progressbar', { name: 'Avancement de Maison à Ivato' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    )
    expect(screen.getByText('Ingénieur : Hery Rabe', { exact: false })).toBeInTheDocument()
  })
})

describe('Projet — client', () => {
  it('consulte sans gérer, puis valide la réception', async () => {
    let current = project({ status: 'termine', progress: 100, can_receive: true })
    let body: Record<string, unknown> = {}
    const { user } = renderAs(
      clientUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    expect(screen.queryByRole('button', { name: 'Ajouter une étape' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Dépendances/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Valider la réception' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Réserves/), 'RAS')
    await user.click(within(dialog).getByRole('button', { name: 'Valider la réception' }))
    expect(await screen.findByText(/Réception validée le/)).toBeInTheDocument()
    expect(body).toEqual({ accepted: true, note: 'RAS' })
    expect(screen.queryByRole('button', { name: 'Clôturer le projet' })).not.toBeInTheDocument()
  })

  it('voit l’historique d’avancement d’une tâche', async () => {
    const { user } = renderAs(
      clientUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    await user.click(await screen.findByRole('button', { name: 'Historique de Fondations' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Fouilles faites')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('En %')).not.toBeInTheDocument()
  })
})

describe('Projet — ingénieur', () => {
  it('démarre les travaux puis saisit un avancement borné', async () => {
    let current = project({ can_manage: true })
    const progressBodies: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
      route(
        () => current,
        [
          http.post('/api/v1/projects/p-1/transition', () => {
            current = { ...current, status: 'en_cours' }
            return HttpResponse.json(current)
          }),
          http.get('/api/v1/tasks/t-1/history', () => HttpResponse.json([])),
          http.post('/api/v1/tasks/t-1/progress', async ({ request }) => {
            progressBodies.push(await request.json())
            current = { ...current, progress: 60, tasks: [task({ progress: 60, status: 'en_cours' })] }
            return HttpResponse.json(current)
          }),
        ],
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Démarrer les travaux' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByText('Statut du projet mis à jour.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Saisir l’avancement de Fondations' }))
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
    expect(screen.getByRole('progressbar', { name: 'Avancement global du projet' })).toHaveAttribute(
      'aria-valuenow',
      '60',
    )
  })

  it('affiche le refus d’une dépendance circulaire', async () => {
    const current = project({
      can_manage: true,
      tasks: [task(), task({ id: 't-2', name: 'Murs', position: 2, depends_on: ['t-1'] })],
    })
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    expect(await screen.findByText('Après : Fondations')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dépendances de Fondations' }))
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
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    await user.click(await screen.findByRole('button', { name: 'Ajouter une étape' }))
    let dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Nom de l’étape'), 'Finitions')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('heading', { name: /2\. Finitions/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sous-tâche de Fondations' }))
    dialog = await screen.findByRole('dialog', { name: /Sous-tâche de « Fondations »/ })
    await user.type(within(dialog).getByLabelText('Nom'), 'Semelles')
    await user.type(within(dialog).getByLabelText('Début'), '2027-02-01')
    await user.type(within(dialog).getByLabelText('Fin'), '2027-01-01')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findByText('La date de fin précède la date de début.')).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('Fin'))
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Dépendances de Semelles' })).toBeInTheDocument()
    expect(bodies).toEqual([
      { name: 'Finitions', position: 2 },
      expect.objectContaining({
        name: 'Semelles',
        parent_id: 't-1',
        stage_id: 's-1',
        start_date: '2027-02-01',
        end_date: null,
        planned_workers: null,
      }),
    ])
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
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    expect(await screen.findByText('À valider')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Examiner' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/Appliquer au projet/)).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))
    expect(await screen.findByText('Planning validé et appliqué.')).toBeInTheDocument()
    expect(reviews).toEqual([{ decision: 'valider', apply: true, note: null }])
  })

  it('ajoute un matériau et signale le dépassement', async () => {
    let current = project({ can_manage: true })
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
              warnings: ['Le coût des matériaux utilisés dépasse le budget du projet.'],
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
    await user.clear(within(dialog).getByLabelText('Quantité utilisée'))
    await user.type(within(dialog).getByLabelText('Quantité utilisée'), '120')
    await user.clear(within(dialog).getByLabelText(/Prix unitaire/))
    await user.type(within(dialog).getByLabelText(/Prix unitaire/), '38000')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(
      await screen.findByText('Le coût des matériaux utilisés dépasse le budget du projet.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: /Ciment/ })).toBeInTheDocument()
  })

  it('clôture après réception (RG17)', async () => {
    let current = project({
      status: 'receptionne',
      can_close: true,
      reception_validated_at: '2027-06-01T08:00:00Z',
    })
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    await user.click(await screen.findByRole('button', { name: 'Clôturer le projet' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clôturer' }))
    expect(await screen.findByText(/Projet clôturé le/)).toBeInTheDocument()
  })

  it('rouvre un chantier déclaré achevé', async () => {
    let action = ''
    let current = project({ status: 'termine', can_reopen: true })
    const { user } = renderAs(
      engineerUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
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
    await user.click(await screen.findByRole('button', { name: 'Rouvrir les travaux' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByRole('button', { name: 'Déclarer les travaux achevés' })).toBeInTheDocument()
    expect(action).toBe('rouvrir')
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
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
      route(() => project()),
    )
    expect(await screen.findByText('Sans durée en jours ouvrés : Murs.')).toBeInTheDocument()
    view.unmount()
    renderAs(
      clientUser(),
      '/projets/p-1',
      '/projets/:id',
      <ProjectDetailPage />,
      route(
        () => project(),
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
    expect(await screen.findByText('19 jours ouvrés')).toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Diagramme de Gantt' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Critique')
    expect(rows[1]).toHaveTextContent('marge 4 j')
    expect(rows[1]).not.toHaveTextContent('Critique')
  })

  it('affiche les photos protégées', async () => {
    const current = project({ can_manage: true })
    let auth: string | null = null
    renderAs(engineerUser(), '/projets/p-1', '/projets/:id', <ProjectDetailPage />, [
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
  })
})
