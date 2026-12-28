import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { today } from '@/lib/format'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { CriticalTask, ProjectDetail, Task } from '@/features/business/types'
import { aiCatalog } from '@/test/ai'
import { adminUser, clientUser, demand, engineerUser, project, renderAs, task } from '@/test/business'

import {
  actualProgress,
  buildRows,
  dayOf,
  endGap,
  expectedProgress,
  firstOfMonth,
  isoOf,
  leafEdges,
  matches,
  pertLayout,
  stepDay,
  toCsv,
  weekday,
  withAncestors,
} from './model'
import { PlanningPage } from './PlanningPage'

const critical = (id: string, name: string, isCritical: boolean): CriticalTask => ({
  id,
  name,
  duration_days: 5,
  early_start: 0,
  early_finish: 5,
  late_start: isCritical ? 0 : 3,
  late_finish: isCritical ? 5 : 8,
  total_float: isCritical ? 0 : 3,
  free_float: isCritical ? 0 : 3,
  critical: isCritical,
  start_date: null,
  end_date: null,
})

// Murs (Nord, Sud) puis Toiture, plus un jalon.
const tasks: Task[] = [
  task({ id: 'murs', name: 'Murs', has_children: true, start_date: null, end_date: null }),
  task({
    id: 'nord',
    name: 'Mur nord',
    parent_id: 'murs',
    start_date: '2027-02-01',
    end_date: '2027-02-05',
    duration_days: 5,
  }),
  task({
    id: 'sud',
    name: 'Élévation sud',
    parent_id: 'murs',
    position: 2,
    start_date: '2027-02-03',
    end_date: '2027-02-12',
    duration_days: 8,
    status: 'en_cours',
    progress: 40,
    priority: 'urgente',
  }),
  task({
    id: 'toit',
    name: 'Toiture',
    position: 2,
    start_date: '2027-02-15',
    end_date: '2027-02-19',
    duration_days: 5,
    depends_on: ['murs'],
  }),
  task({
    id: 'jalon',
    name: 'Contrôle',
    position: 3,
    start_date: '2027-02-19',
    end_date: '2027-02-19',
    duration_days: 0,
  }),
]
const site = (overrides: Partial<ProjectDetail> = {}) =>
  project({ status: 'en_cours', tasks, can_manage: true, ...overrides })
const path = {
  missing: [],
  total_days: 15,
  start_date: '2027-02-01',
  end_date: '2027-02-19',
  tasks: [
    critical('nord', 'Mur nord', false),
    critical('sud', 'Élévation sud', true),
    critical('toit', 'Toiture', true),
    critical('jalon', 'Contrôle', false),
  ],
}

describe('Modèle du planning', () => {
  const rows = buildRows(site(), path.tasks)
  const find = (id: string) => {
    const row = rows.find((r) => r.task.id === id)
    if (!row) throw new Error(id)
    return row
  }
  const names = (query: string) =>
    rows.filter((r) => matches(r, new URLSearchParams(query))).map((r) => r.task.id)

  it('pondère uniquement les feuilles de travaux par leur référence', () => {
    const rows = buildRows(
      site({
        tasks: [
          task({ id: 'lot', has_children: true, duration_days: 90 }),
          ...[20, 10, 15, 15].map((baseline_days, i) =>
            task({
              id: 't' + String(i),
              parent_id: 'lot',
              duration_days: 30,
              baseline_days,
              progress: [75, 60, 20, 0][i] ?? 0,
            }),
          ),
          task({ id: 'pv', work_kind: 'reception', duration_days: 5 }),
          task({ id: 'etude', work_kind: 'prior_study', duration_days: 20, progress: 100 }),
        ],
      }),
      [],
      false,
    )
    expect(actualProgress(rows)).toBe(40)
    expect(actualProgress([])).toBeNull()
  })

  it('calcule les jours sans décalage de fuseau', () => {
    expect(isoOf(dayOf('2027-03-28') + 1)).toBe('2027-03-29')
    expect(weekday(dayOf('2027-02-01'))).toBe(0)
    expect(isoOf(stepDay(dayOf('2027-02-05'), 1))).toBe('2027-02-08')
    expect(isoOf(stepDay(dayOf('2027-02-08'), -1))).toBe('2027-02-05')
    expect(isoOf(firstOfMonth(dayOf('2027-01-31'), 1))).toBe('2027-02-01')
  })

  it('une tâche découpée couvre ses sous-tâches et hérite du caractère critique', () => {
    const walls = find('murs')
    expect([walls.start, walls.end]).toEqual([dayOf('2027-02-01'), dayOf('2027-02-12')])
    expect(walls.isCritical).toBe(true)
    expect(find('jalon').milestone).toBe(true)
  })

  it('conserve l’ordre des étapes et trie chaque fratrie par début puis position, sans date à la fin', () => {
    const data = site({
      stages: [
        { id: 's-1', name: 'Façade', position: 1, progress: 0 },
        { id: 's-2', name: 'Toiture', position: 2, progress: 0 },
      ],
      tasks: [
        task({ id: 'sans', position: 1, start_date: null, end_date: null }),
        task({ id: 'mur', position: 2, has_children: true, start_date: '2027-03-01' }),
        task({ id: 'sud', parent_id: 'mur', position: 1, start_date: '2027-02-08' }),
        task({ id: 'nord', parent_id: 'mur', position: 2, start_date: '2027-02-01' }),
        task({ id: 'lot-b', position: 4, start_date: '2027-02-02' }),
        task({ id: 'lot-a', position: 3, start_date: '2027-02-02' }),
        task({ id: 'toit', stage_id: 's-2', start_date: '2027-01-04' }),
      ],
    })
    expect(buildRows(data, []).map((r) => r.task.id)).toEqual([
      'mur',
      'nord',
      'sud',
      'lot-a',
      'lot-b',
      'sans',
      'toit',
    ])
  })

  it('filtre sans tenir compte des accents et garde les parents', () => {
    expect(names('q=elevation')).toEqual(['sud'])
    expect(withAncestors(rows, [find('sud')]).map((r) => r.task.id)).toEqual(['murs', 'sud'])
    expect(names('priorite=urgente&statut=en_cours')).toEqual(['sud'])
    expect(names('critiques=1')).toEqual(['murs', 'sud', 'toit'])
    expect(names('du=2027-02-13&au=2027-02-16')).toEqual(['toit'])
    expect(names('sous=0')).toEqual(['murs', 'toit', 'jalon'])
  })

  it('masquer les sous-tâches fait compter la tâche principale dans les vues à plat', () => {
    const flat = buildRows(site(), path.tasks, true).filter((r) => r.unit)
    expect(flat.map((r) => r.task.id)).toEqual(['murs', 'toit', 'jalon'])
  })

  it('mesure l’avancement attendu et les écarts de fin', () => {
    expect(expectedProgress([find('nord')], dayOf('2027-02-01'))).toBe(0)
    expect(expectedProgress([find('nord')], dayOf('2027-02-03'))).toBe(40)
    expect(expectedProgress([find('nord')], dayOf('2027-03-01'))).toBe(100)
    expect(expectedProgress([], 0)).toBeNull()
    const done = { ...find('nord'), task: task({ actual_end_date: '2027-02-08', progress: 100 }) }
    expect(endGap(done, 0)).toBe(3)
    expect(endGap(find('toit'), dayOf('2027-02-01'))).toBeNull()
  })

  it('réseau : une dépendance vers un regroupement part de ses sous-tâches', () => {
    const edges = leafEdges(tasks)
    expect(edges).toEqual([
      { from: 'nord', to: 'toit' },
      { from: 'sud', to: 'toit' },
    ])
    const layout = pertLayout(['nord', 'sud', 'toit', 'jalon'], edges)
    expect(layout.get('toit')?.col).toBe(1)
    expect(layout.get('sud')?.col).toBe(0)
    expect(() =>
      pertLayout(
        ['a', 'b'],
        [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'a' },
        ],
      ),
    ).not.toThrow()
  })

  it('export CSV : échappe les séparateurs et neutralise les formules', () => {
    const trapped = site({ tasks: [task({ name: '=HYPERLINK("x";"y")', progress: 12.5 })] })
    const csv = toCsv(trapped, buildRows(trapped, []))
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain(`"'=HYPERLINK(""x"";""y"")"`)
    expect(csv).toContain(';12,5;')
  })
})

describe('Espace de planification', () => {
  const open = (
    search = '',
    data = site(),
    user = engineerUser(),
    handlers = [] as ReturnType<typeof http.get>[],
  ) =>
    renderAs(user, `/projets/p-1/planning${search}`, '/projets/:id/planning', <PlanningPage />, [
      http.get('/api/v1/projects/p-1', () => HttpResponse.json(data)),
      http.get('/api/v1/tasks/:id/history', () => HttpResponse.json([])),
      http.get('/api/v1/projects/p-1/critical-path', () => HttpResponse.json(path)),
      ...handlers,
      http.post('/api/v1/ai/task', () =>
        HttpResponse.json({
          unit: 'm³',
          labour_hours: 96,
          duration_days: 2,
          materials: [],
          warnings: [],
          notice: 'IA',
        }),
      ),
      http.post('/api/v1/ai/stage', () =>
        HttpResponse.json({ duration_days: 4, warnings: [], notice: 'IA' }),
      ),
      http.post('/api/v1/projects/p-1/planning/preview-dates', () =>
        HttpResponse.json({ start_date: '2027-01-04', end_date: '2027-01-04' }),
      ),
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
    ])

  it('reprend l’effectif et les retards connus et ne demande que la date de reprise manquante', async () => {
    const base = '/api/v1/projects/p-1/planning/scenarios'
    const data = site({
      workforce_capacity: 9,
      planned_end_date: '2099-05-12',
      tasks: tasks.map((t) =>
        t.id === 'sud' ? { ...t, active_delay: { id: 'incident', reason: 'Pluie' } } : t,
      ),
    })
    let submitted: unknown
    const { user } = open('', data, engineerUser(), [
      http.get(base, () => HttpResponse.json([])),
      http.post(base, async ({ request }) => {
        submitted = await request.json()
        return HttpResponse.json(
          { error: { code: 'planning_infeasible', message: 'Indisponible.' } },
          { status: 409 },
        )
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Outils du planning' }))
    await user.click(screen.getByRole('menuitem', { name: 'Optimiser le planning' }))
    expect(await screen.findByText(/9 ouvriers sur le chantier/)).toBeVisible()
    expect(screen.queryByLabelText('Ouvriers disponibles')).not.toBeInTheDocument()
    expect(screen.getByText('Retard signalé : Pluie')).toBeVisible()
    const resume = screen.getByLabelText(/^Reprise de « .* » possible le/)
    expect(resume).toHaveValue('')
    fireEvent.change(resume, { target: { value: '2099-05-03' } })
    await user.click(screen.getByRole('button', { name: 'Proposer un planning' }))
    await waitFor(() =>
      expect(submitted).toMatchObject({
        capacity: 9,
        deadline: null,
        incidents: [{ task_id: 'sud', reason: 'Pluie', available_on: '2099-05-03', material_id: null }],
      }),
    )
  })

  it('reprend les paramètres applicables, sans réintroduire un retard résolu', async () => {
    const base = '/api/v1/projects/p-1/planning/scenarios'
    const item = { id: 'nord', active_delay: { id: 'old', reason: 'Pluie' } }
    const previous = {
      id: 's',
      created_at: '2026-01-01T00:00:00Z',
      applied_at: '2026-01-02T00:00:00Z',
      snapshot: { tasks: [item] },
      parameters: {
        objective: 'cost',
        capacity: 5,
        daily_cost: 12000,
        mobilization_cost: 35000,
        deadline: '2099-06-01',
        locked: [],
        delays: { murs: 2 },
        incidents: [{ task_id: 'nord', available_on: '2099-05-01', reason: 'Pluie', material_id: null }],
        shortages: [{ start: '2020-01-01', end: '2020-01-02', unavailable: 2 }],
      },
    }
    const { user } = open('', site({ workforce_capacity: 10 }), engineerUser(), [
      http.get(base, () => HttpResponse.json([previous])),
    ])
    await user.click(await screen.findByRole('button', { name: 'Outils du planning' }))
    await user.click(screen.getByRole('menuitem', { name: 'Optimiser le planning' }))
    expect(await screen.findByText(/10 ouvriers sur le chantier/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Modifier l’effectif' }))
    expect(screen.getByLabelText('Ouvriers disponibles')).toHaveValue(10)
    expect(screen.getByRole('radio', { name: 'Dépenser le moins possible' })).toBeChecked()
    expect(screen.getByLabelText('Frais de chantier par jour (Ar)')).toHaveValue(12000)
    expect(screen.getByLabelText('Frais d’installation par ouvrier (Ar)')).toHaveValue(35000)
    expect(screen.queryByText(/Retard pris en compte|Retard signalé :/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Finir le plus tôt possible' }))
    expect(screen.queryByLabelText('Frais de chantier par jour (Ar)')).not.toBeInTheDocument()
  })

  it('réutilise une date simulée pour le même signalement sans la redemander', async () => {
    const base = '/api/v1/projects/p-1/planning/scenarios'
    const active = { id: 'pluie', reason: 'Intempéries' }
    const data = site({
      tasks: [
        task({ id: 'sud', active_delay: active, planned_workers: 4 }),
        task({ id: 'blocked', status: 'bloquee', active_delay: active }),
      ],
    })
    const scenario = {
      id: 's',
      created_at: '2026-01-01T00:00:00Z',
      applied_at: null,
      snapshot: { tasks: data.tasks },
      parameters: {
        objective: 'duration',
        capacity: 8,
        daily_cost: 0,
        mobilization_cost: 0,
        deadline: null,
        locked: [],
        delays: {},
        shortages: [],
        incidents: [
          { task_id: 'sud', available_on: '2099-05-01', reason: 'Intempéries', material_id: 'supprime' },
        ],
      },
    }
    const { user } = open('', data, engineerUser(), [http.get(base, () => HttpResponse.json([scenario]))])
    await user.click(await screen.findByRole('button', { name: 'Outils du planning' }))
    await user.click(screen.getByRole('menuitem', { name: 'Optimiser le planning' }))
    expect(await screen.findByLabelText('Ouvriers disponibles')).toHaveValue(8)
    expect(screen.getAllByText(/Retard pris en compte : .*2099/)).toHaveLength(1)
    expect(screen.queryByLabelText(/^Reprise de/)).not.toBeInTheDocument()
  })

  it('retire le signalement des étapes et limite le choix aux sous-tâches disponibles', async () => {
    let sent: unknown
    const data = site({
      tasks: [
        ...tasks,
        task({ id: 'other', stage_id: 's-2', name: 'Autre lot' }),
        task({ id: 'done', progress: 100, status: 'terminee' }),
        task({ id: 'paused', status: 'bloquee' }),
      ],
    })
    const { user } = open('', data, engineerUser(), [
      http.post('/api/v1/projects/p-1/stages/s-1/delay', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({
          ...data,
          tasks: data.tasks.map((t) =>
            t.id === 'nord'
              ? { ...t, active_delay: { id: 'event', reason: 'Pluie', available_on: '2099-01-15' } }
              : t,
          ),
        })
      }),
    ])
    const button = await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' })
    expect(screen.queryByRole('button', { name: 'Signaler un retard' })).not.toBeInTheDocument()
    await user.click(button)
    const menu = within(screen.getByRole('menu', { name: 'Actions de l’étape Gros œuvre' }))
    expect(menu.getByRole('menuitem', { name: 'Modifier' })).toBeEnabled()
    expect(menu.getByRole('menuitem', { name: 'Dupliquer' })).toBeEnabled()
    expect(menu.getByRole('menuitem', { name: 'Supprimer' })).toBeDisabled()
    expect(menu.getAllByRole('menuitem')).toHaveLength(3)
    expect(menu.queryByRole('menuitem', { name: 'Signaler un retard' })).toBeNull()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Actions de la tâche Murs' }))
    await user.click(screen.getByRole('menuitem', { name: 'Signaler un retard' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Signaler un retard · Murs' }))
    expect(dialog.getByRole('option', { name: 'Toutes les sous-tâches (2)' })).toBeInTheDocument()
    expect(dialog.queryByText('Autre lot')).toBeNull()
    expect(dialog.getByRole('button', { name: 'Enregistrer le retard' })).toBeDisabled()
    await user.selectOptions(dialog.getByLabelText('Travaux concernés'), 'nord')
    await user.type(dialog.getByLabelText('Motif du retard'), 'Pluie')
    fireEvent.change(dialog.getByLabelText('Reprise possible le'), { target: { value: '2099-01-15' } })
    await user.click(dialog.getByRole('button', { name: 'Enregistrer le retard' }))
    expect(await screen.findByText('Retard signalé')).toBeVisible()
    expect(screen.getByText('1 retard signalé')).toBeVisible()
    expect(sent).toEqual({ task_ids: ['nord'], resolved: false, reason: 'Pluie', available_on: '2099-01-15' })
  })

  it('transmet la date de reprise du signalement à l’optimisation puis permet une résolution', async () => {
    const data = site({ tasks: [task({ name: 'Semelles', duration_days: 5 })] })
    const base = '/api/v1/projects/p-1'
    let resolved = false
    const { user } = open('', data, engineerUser(), [
      http.get(base + '/planning/scenarios', () => HttpResponse.json([])),
      http.post(base + '/stages/s-1/delay', async ({ request }) => {
        const body = (await request.json()) as { resolved: boolean }
        resolved = body.resolved
        return HttpResponse.json(
          resolved
            ? data
            : {
                ...data,
                tasks: [
                  task({
                    name: 'Semelles',
                    duration_days: 5,
                    active_delay: { id: 'weather', reason: 'Orage', available_on: '2099-05-07' },
                  }),
                ],
              },
        )
      }),
    ])
    const menu = await screen.findByRole('button', { name: 'Actions de la tâche Semelles' })
    await user.click(menu)
    await user.click(screen.getByRole('menuitem', { name: 'Signaler un retard' }))
    await user.type(screen.getByLabelText('Motif du retard'), 'Orage')
    fireEvent.change(screen.getByLabelText('Reprise possible le'), { target: { value: '2099-05-07' } })
    await user.click(screen.getByRole('button', { name: 'Enregistrer et optimiser' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Optimiser le planning' }))
    expect(await dialog.findByText(/Retard pris en compte : Semelles, reprise le .*2099/)).toBeVisible()
    await user.click(dialog.getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(menu)
    await user.click(screen.getByRole('menuitem', { name: 'Résoudre le retard' }))
    await user.type(screen.getByLabelText('Motif de résolution'), 'Reprise')
    await user.click(screen.getByRole('button', { name: 'Confirmer la résolution' }))
    await waitFor(() => expect(resolved).toBe(true))
    await waitFor(() => expect(screen.queryByText('Retard signalé')).not.toBeInTheDocument())
  })

  it('simule sans modifier les tâches et exige la confirmation des dates', async () => {
    const base = '/api/v1/projects/p-1/planning/scenarios'
    const data = site()
    const metrics = { finish: '2027-02-19', days: 15, cost: null, peak: 5, late_days: 0, incomplete: false }
    let saved = false
    let applied = false
    const scenario = {
      id: 'scenario',
      created_at: '2027-02-01T00:00:00Z',
      applied_at: null,
      parameters: {
        objective: 'duration',
        daily_cost: 0,
        mobilization_cost: 0,
        capacity: 6,
        deadline: null,
        shortages: [],
        incidents: [],
        delays: {},
        locked: [],
      },
      snapshot: { tasks, stages: data.stages },
      result: {
        before: metrics,
        after: metrics,
        optimal: true,
        assumptions: [],
        changes: tasks.map((t) => ({
          id: t.id,
          name: t.name,
          start: t.start_date,
          end: t.end_date,
          proposed_start: t.start_date,
          proposed_end: t.end_date,
          critical: true,
          reason: 'Dates figées.',
        })),
      },
    }
    const { user } = open('', data, engineerUser(), [
      http.get(base, () => HttpResponse.json(saved ? [scenario] : [])),
      http.post(base, async ({ request }) => {
        expect(await request.json()).toMatchObject({ capacity: 6, objective: 'duration', locked: [] })
        saved = true
        return HttpResponse.json(scenario, { status: 201 })
      }),
      http.post(base + '/scenario/apply', () => {
        applied = true
        return HttpResponse.json(data)
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Outils du planning' }))
    await user.click(screen.getByRole('menuitem', { name: 'Optimiser le planning' }))
    expect(await screen.findByLabelText('Ouvriers disponibles')).toHaveValue(6)
    await user.click(screen.getByRole('button', { name: 'Proposer un planning' }))
    expect(await screen.findByText('Gantt avant et après')).toBeInTheDocument()
    expect(document.querySelector('[data-gantt="initial"]')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Modifier les réglages' }))
    expect(screen.getByLabelText('Ouvriers disponibles')).toHaveValue(6)
    await user.selectOptions(screen.getByLabelText('Propositions enregistrées'), 'scenario')
    await user.click(screen.getByRole('button', { name: 'Appliquer ces dates' }))
    expect(applied).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Appliquer les dates' }))
    await waitFor(() => expect(applied).toBe(true))
  })

  it('explique un calcul irréalisable et laisse corriger l’effectif', async () => {
    const base = '/api/v1/projects/p-1/planning/scenarios'
    const data = site({
      workforce_capacity: 6,
      labor: [
        {
          id: 'aff',
          worker: 'Hery',
          task_id: 'nord',
          qualification: 'Maçon',
          unit: 'jour',
          planned: 5,
          actual: null,
          rate: 15000,
          receipt: null,
          planned_cost: 75000,
          actual_cost: null,
        },
      ],
    })
    const { user } = open('', data, engineerUser(), [
      http.get(base, () => HttpResponse.json([])),
      http.post(base, async ({ request }) => {
        expect(await request.json()).toMatchObject({
          capacity: 6,
          shortages: [],
          locked: [],
          delays: {},
          deadline: null,
        })
        return HttpResponse.json(
          { error: { code: 'planning_infeasible', message: 'Créneau incompatible.' } },
          { status: 409 },
        )
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Outils du planning' }))
    await user.click(screen.getByRole('menuitem', { name: 'Optimiser le planning' }))
    expect(screen.queryByLabelText('Maçon')).not.toBeInTheDocument()
    expect(await screen.findByText(/6 ouvriers sur le chantier/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Proposer un planning' }))
    expect(await screen.findByText('Créneau incompatible.')).toBeInTheDocument()
    expect(screen.getByLabelText('Ouvriers disponibles')).toHaveValue(6)
    expect(screen.queryByRole('button', { name: 'Appliquer ces dates' })).not.toBeInTheDocument()
  })

  it('réserve l’optimisation à l’ingénieur responsable', async () => {
    open('', site({ can_manage: false }), clientUser())
    await screen.findByText('Planning des travaux')
    expect(screen.queryByRole('button', { name: 'Outils du planning' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: /Optimiser le planning|Historique des scénarios/ }),
    ).not.toBeInTheDocument()
  })

  it('regroupe les vues et filtre les urgences depuis le résumé', async () => {
    const { user, router } = open(
      '',
      site({ tasks: tasks.map((t) => (t.id === 'nord' ? { ...t, is_late: true, status: 'bloquee' } : t)) }),
    )
    const nav = within(await screen.findByRole('navigation', { name: 'Vues du planning' }))
    for (const [name, labels] of [
      ['Tâches', ['Tableau', 'Kanban']],
      ['Dates', ['Gantt', 'Calendrier']],
      ['Analyse', ['Vue d’ensemble', 'PERT', 'Estimations IA']],
    ] as const) {
      expect(
        nav
          .getAllByRole('group', { name })
          .flatMap((group) => within(group).queryAllByRole('link'))
          .map((l) => l.textContent),
      ).toEqual(labels)
    }
    await user.click(screen.getByRole('button', { name: /Échéances dépassées 1/ }))
    expect(router.state.location.search).toBe('?retard=1')
    expect(screen.getByRole('button', { name: 'Mur nord' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Toiture' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Échéances dépassées 1/ }))
    await user.click(screen.getByRole('button', { name: /Bloquées 1/ }))
    expect(router.state.location.search).toBe('?statut=bloquee')
    await user.selectOptions(nav.getByRole('combobox'), '?statut=bloquee&vue=gantt')
    expect(router.state.location.search).toBe('?statut=bloquee&vue=gantt')
  })

  it('garde les filtres en changeant de vue et les réinitialise', async () => {
    const { user, router } = open('?vue=tableau')
    await user.type(await screen.findByRole('searchbox', { name: 'Rechercher une tâche' }), 'toit')
    expect(screen.queryByRole('button', { name: 'Mur nord' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Kanban' }))
    expect(router.state.location.search).toBe('?vue=kanban&q=toit')
    expect(screen.getByText('1 sur 4 tâches')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    expect(router.state.location.search).toBe('?vue=kanban')
    expect(screen.getByRole('button', { name: /Mur nord/ })).toBeInTheDocument()
  })

  it('conserve la recherche en consultant l’historique du tableau et distingue les exports', async () => {
    const { user, router } = open('?q=toit')
    await user.click(await screen.findByRole('button', { name: 'Exporter' }))
    expect(screen.getByRole('menuitem', { name: 'Planning filtré (CSV)' })).toBeVisible()
    expect(screen.getByRole('menuitem', { name: 'Relevés vérifiés (JSON)' })).toBeVisible()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('link', { name: 'Estimations IA' }))
    await user.click(await screen.findByText('Historique des estimations (0)'))
    expect(router.state.location.search).toBe('?q=toit&vue=estimations')
    expect(await screen.findByText('Aucune estimation pour l’instant.')).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'Tableau' }))
    expect(screen.getByRole('searchbox')).toHaveValue('toit')
    expect(screen.getByRole('button', { name: 'Toiture' })).toBeVisible()
  })

  it('ne propose au client ni les estimations ni les relevés, même avec un lien direct', async () => {
    const { user } = open('?vue=estimations', site({ can_manage: false }), clientUser())
    expect(await screen.findByRole('link', { name: 'Tableau' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Estimations IA' })).toBeNull()
    expect(screen.queryByText(/Historique des estimations/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Exporter' }))
    expect(screen.getByRole('menuitem', { name: 'Planning (CSV)' })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: /Relevés/ })).toBeNull()
  })

  it('ne signale dans le tableau que les priorités inhabituelles', async () => {
    open(
      '',
      site({ tasks: [task({ name: 'Dalle' }), task({ id: 'u', name: 'Drain', priority: 'urgente' })] }),
    )
    expect(await screen.findByRole('row', { name: /Drain.*Urgente/ })).toBeVisible()
    expect(screen.queryByText('Normale')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Priorité' })).toBeNull()
  })

  it('replie puis déplie toutes les étapes et ouvre une sous-tâche', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Tout replier' }))
    expect(screen.queryByRole('button', { name: 'Toiture' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tout déplier' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une sous-tâche à Toiture' }))
    expect(screen.getByRole('dialog', { name: /Sous-tâche de « Toiture »/ })).toBeInTheDocument()
  })

  it('cible les sous-tâches du seul groupe choisi puis une seule tâche depuis sa ligne', async () => {
    let sent: unknown
    const { user } = open('', site(), engineerUser(), [
      http.post('/api/v1/projects/p-1/stages/s-1/delay', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(site())
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Murs' }))
    await user.click(screen.getByRole('menuitem', { name: 'Signaler un retard' }))
    const group = within(screen.getByRole('dialog', { name: 'Signaler un retard · Murs' }))
    expect(group.getByRole('option', { name: 'Toutes les sous-tâches (2)' })).toBeInTheDocument()
    expect(group.queryByRole('option', { name: 'Toiture' })).toBeNull()
    await user.click(group.getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(screen.getByRole('button', { name: 'Actions de la tâche Mur nord' }))
    expect(screen.getByRole('menuitem', { name: 'Dupliquer' })).toBeEnabled()
    await user.click(screen.getByRole('menuitem', { name: 'Signaler un retard' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Signaler un retard · Mur nord' }))
    expect(dialog.queryByLabelText('Travaux concernés')).toBeNull()
    await user.type(dialog.getByLabelText('Motif du retard'), 'Orage')
    await user.click(dialog.getByRole('button', { name: 'Enregistrer le retard' }))
    await waitFor(() => expect(sent).toMatchObject({ task_ids: ['nord'], reason: 'Orage', resolved: false }))
  })

  it('duplique une sous-tâche sans reprendre son avancement ni son retard', async () => {
    let sent: unknown
    const { user } = open('', site(), engineerUser(), [
      http.post('/api/v1/projects/p-1/tasks', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(site(), { status: 201 })
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Élévation sud' }))
    await user.click(screen.getByRole('menuitem', { name: 'Dupliquer' }))
    expect(await screen.findByText('Tâche dupliquée.')).toBeVisible()
    expect(sent).toMatchObject({
      name: 'Copie · Élévation sud',
      parent_id: 'murs',
      stage_id: 's-1',
      duration_days: 8,
    })
    expect(sent).not.toHaveProperty('progress')
    expect(sent).not.toHaveProperty('active_delay')
  })

  it('ouvre la prédiction IA depuis une sous-tâche et exclut la tâche parente', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Mur nord' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    expect(screen.queryByRole('button', { name: /Prédiction IA/ })).toBeNull()
    const dialog = screen.getByRole('dialog', { name: 'Modifier « Mur nord »' })
    await user.click(within(dialog).getByRole('button', { name: 'Plus d’options' }))
    expect(within(dialog).getByRole('button', { name: 'Estimation IA' })).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(screen.getByRole('button', { name: 'Actions de la tâche Murs' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const parentDialog = await screen.findByRole('dialog', { name: 'Modifier « Murs »' })
    await user.click(within(parentDialog).getByRole('button', { name: 'Plus d’options' }))
    expect(within(parentDialog).getByRole('button', { name: 'Estimation IA' })).toBeDisabled()
    expect(within(parentDialog).getByText('Estimez plutôt ses sous-tâches.')).toBeVisible()
  })

  it('associe le repère personnel à la tâche créée sans modifier le contrat API', async () => {
    const created = task({ id: 'new-wall', name: 'Mur est' })
    const { user } = open('', site(), engineerUser(), [
      http.post('/api/v1/projects/p-1/tasks', async ({ request }) => {
        expect(await request.json()).not.toHaveProperty('manual_float')
        return HttpResponse.json(site({ tasks: [...tasks, created] }))
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Ajouter une tâche à Gros œuvre' }))
    const form = within(screen.getByRole('dialog'))
    await user.type(form.getByLabelText('Nom'), created.name)
    await user.click(form.getByRole('button', { name: 'Plus d’options' }))
    await user.type(form.getByLabelText('Repère personnel (jours ouvrés)'), '2.5')
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('row', { name: /Mur est.*Repère · 2,5 j/ })).toBeVisible()
  })

  it('garde la marge calculée visible à côté du repère personnel', async () => {
    const { user } = open()
    const edit = await screen.findByRole('button', { name: 'Actions de la tâche Mur nord' })
    await user.click(edit)
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const margin = () => screen.getByLabelText('Repère personnel (jours ouvrés)')
    const save = () =>
      user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Enregistrer' }))
    expect(margin()).not.toBeVisible()
    const options = () => user.click(screen.getByRole('button', { name: 'Plus d’options' }))
    await options()
    expect(await screen.findByText(/Marge calculée : 3 j/)).toBeVisible()
    expect(margin()).toHaveValue(null)
    fireEvent.change(margin(), { target: { value: '-1' } })
    await options()
    expect(margin()).not.toBeVisible()
    await save()
    expect(await screen.findByText('La marge doit être positive ou nulle.')).toBeVisible()
    fireEvent.change(margin(), { target: { value: '0' } })
    await save()
    expect(await screen.findByRole('row', { name: /Mur nord.*3 j.*Repère · 0 j/ })).toBeVisible()
    await user.click(edit)
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    expect(margin()).toHaveValue(0)
    await options()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retirer' }))
    expect(margin()).toHaveValue(null)
    await save()
    await waitFor(() => expect(screen.queryByText(/^Repère ·/)).toBeNull())
  })

  it('ajuste le calendrier en cours sans proposer de nouvelle estimation ni de découpage', async () => {
    const changes: unknown[] = []
    const { user } = open('', site(), engineerUser(), [
      http.post('/api/v1/projects/p-1/planning/preview-dates', async ({ request }) => {
        expect(await request.json()).toMatchObject({ start_date: '2027-02-03', duration_days: 3 })
        return HttpResponse.json({ start_date: '2027-02-03', end_date: '2027-02-05' })
      }),
      http.put('/api/v1/tasks/sud', async ({ request }) => {
        changes.push(await request.json())
        return HttpResponse.json(site())
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Actions de la tâche Élévation sud' }))
    await user.click(screen.getByRole('menuitem', { name: 'Modifier' }))
    const form = within(await screen.findByRole('dialog', { name: 'Modifier « Élévation sud »' }))
    await user.click(form.getByRole('button', { name: 'Plus d’options' }))
    expect(form.getByRole('button', { name: 'Estimation IA' })).toBeDisabled()
    for (const label of ['durée', 'effectif prévu', 'quantité prévue', 'unité de mesure']) {
      expect(form.getByRole('button', { name: 'IA · ' + label })).toBeDisabled()
    }
    expect(form.getByText('Cette tâche a déjà commencé.')).toBeVisible()
    const days = form.getByLabelText('Durée (jours ouvrés)')
    await user.clear(days)
    await user.type(days, '3')
    expect(form.getByLabelText('Début')).toHaveAttribute('readonly')
    expect(await form.findByText(/Avant modification · 3 février 2027 → 12 février 2027/)).toBeVisible()
    expect(form.getByText('Après modification · 3 février 2027 → 5 février 2027')).toBeVisible()
    expect(await form.findByText('Fin prévue · 5 février 2027')).toBeVisible()
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(changes[0]).toMatchObject({ start_date: '2027-02-03', duration_days: 3 }))
    expect(screen.queryByRole('button', { name: 'Ajouter une sous-tâche à Élévation sud' })).toBeNull()
  })

  it('réserve la validation aux travaux achevés et conserve l’historique après vérification', async () => {
    const { user } = open(
      '',
      site({
        tasks: [
          task({ name: 'Dalle', progress: 100, status: 'terminee' }),
          task({
            id: 'ok',
            name: 'Enduit',
            progress: 100,
            status: 'terminee',
            validated_at: '2027-02-01T09:00:00Z',
          }),
          task({ id: 'blocked', name: 'Peinture', status: 'bloquee' }),
        ],
      }),
    )
    await user.click(await screen.findByRole('button', { name: 'Actions de l’étape Gros œuvre' }))
    expect(screen.getByRole('menuitem', { name: 'Supprimer' })).toBeDisabled()
    expect(screen.queryByRole('menuitem', { name: 'Signaler un retard' })).toBeNull()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Actions de la tâche Peinture' }))
    expect(screen.getByRole('menuitem', { name: 'Signaler un retard' })).toBeDisabled()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Actions de la tâche Dalle' }))
    expect(screen.getByRole('menuitem', { name: 'Modifier' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Mettre à jour l’avancement de Enduit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mettre à jour l’avancement de Peinture' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Dalle' }))
    expect(screen.queryByRole('button', { name: 'Signaler un blocage' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Vérifier les travaux' }))
    expect(await screen.findByLabelText('J’ai contrôlé et validé ces travaux')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(screen.getByRole('button', { name: 'Enduit' }))
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Historique' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Vérifier les travaux' })).toBeNull()
  })

  it('actualise la sous-tâche dans le tableau après enregistrement', async () => {
    const { user } = open('', site(), engineerUser(), [
      http.post('/api/v1/tasks/sud/progress', () =>
        HttpResponse.json(
          site({
            tasks: tasks.map((t) => (t.id === 'sud' ? { ...t, progress: 100, status: 'terminee' } : t)),
          }),
        ),
      ),
    ])
    const update = await screen.findByRole('button', { name: 'Mettre à jour l’avancement de Élévation sud' })
    expect(update).toHaveAttribute('title', 'Mettre à jour l’avancement')
    expect(screen.queryByRole('button', { name: 'Mettre à jour l’avancement de Murs' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mettre à jour l’avancement de Gros œuvre' })).toBeNull()
    await user.click(update)
    const panel = within(screen.getByRole('dialog'))
    expect(panel.getByText('Constaté aujourd’hui')).toBeVisible()
    expect(panel.getByLabelText('En %')).toHaveValue(40)
    fireEvent.change(panel.getByLabelText('En %'), { target: { value: '100' } })
    expect(panel.getByText('+60 points')).toBeVisible()
    expect(panel.getByText(/Avant : 40 %/)).toBeVisible()
    await user.click(panel.getByRole('button', { name: 'Modifier la date' }))
    expect(panel.getByLabelText('Date du constat')).toHaveValue(today())
    await user.click(panel.getByRole('button', { name: 'Enregistrer' }))
    const row = await screen.findByRole('row', { name: /Élévation sud.*Terminée.*100/ })
    expect(row.querySelector('[style*="width: 100%"]')).toBeInTheDocument()
  })

  it('prévisualise le relevé cumulé et conserve la saisie initiale en cas d’annulation', async () => {
    const data = site({ tasks: [task({ name: 'Dalle', target_quantity: 80, unit: 'm²', progress: 25 })] })
    const { user } = open('', data)
    const update = await screen.findByRole('button', { name: 'Mettre à jour l’avancement de Dalle' })
    await user.click(update)
    const panel = within(screen.getByRole('dialog'))
    await user.type(panel.getByLabelText(/Relevé cumulé/), '30')
    expect(panel.getByLabelText('En %')).toBeDisabled()
    expect(panel.getByLabelText('En %')).toHaveValue(37.5)
    expect(panel.getByText('+12,5 points')).toBeVisible()
    await user.click(panel.getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(update)
    expect(screen.getByLabelText('En %')).toHaveValue(25)
  })

  it('tableau : réduire une tâche masque ses sous-tâches', async () => {
    const { user } = open('?vue=tableau')
    await user.click(await screen.findByRole('button', { name: 'Réduire Murs' }))
    expect(screen.queryByRole('button', { name: 'Mur nord' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Toiture' })).toBeInTheDocument()
  })

  it('Gantt : flèches pour déplacer, Maj + flèches pour la durée, jamais un week-end', async () => {
    const sent: unknown[] = []
    const { user } = open('?vue=gantt', site(), engineerUser(), [
      http.put('/api/v1/tasks/toit/schedule', async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json(site())
      }),
    ])
    const bar = await screen.findByRole('button', {
      name: /^Toiture, du 15 févr\. au 19 févr\., 0 %, critique/,
    })
    bar.focus()
    await user.keyboard('{ArrowLeft}')
    await waitFor(() => expect(sent).toEqual([{ start_date: '2027-02-12', end_date: null }]))
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
    await waitFor(() => expect(sent[1]).toEqual({ start_date: '2027-02-15', end_date: '2027-02-22' }))
  })

  it('Kanban : déposer une carte ouvre la saisie qui correspond à la colonne', async () => {
    const { user } = open('?vue=kanban')
    const card = await screen.findByRole('button', { name: /Élévation sud/ })
    const data = { setData: () => undefined, effectAllowed: '' }
    const dropOn = (name: RegExp) => {
      fireEvent.dragStart(card, { dataTransfer: data })
      const column = screen.getByRole('region', { name })
      fireEvent.dragOver(column)
      fireEvent.drop(column)
    }
    dropOn(/^Terminée/)
    const dialog = screen.getByRole('dialog', { name: /Avancement — Élévation sud/ })
    expect(within(dialog).getByLabelText('En %')).toHaveValue(100)
    await user.click(within(dialog).getByRole('button', { name: 'Fermer la fenêtre' }))
    dropOn(/^Bloquée/)
    await user.click(screen.getByRole('button', { name: 'Signaler un blocage' }))
    expect(screen.getByText('Indiquez le motif du blocage.')).toBeInTheDocument()
  })

  it('le compteur « Tâches terminées » ouvre la liste correspondante', async () => {
    const { user } = open(
      '?vue=pert',
      site({
        tasks: [
          task({ id: 'dalle', name: 'Dalle', status: 'terminee', progress: 100 }),
          task({ id: 'murs', name: 'Murs' }),
        ],
      }),
    )
    await user.click(await screen.findByRole('button', { name: /^1 \/ 2 ?tâches terminées, filtrer/ }))
    expect(await screen.findByRole('button', { name: 'Dalle' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Murs' })).toBeNull()
  })

  it('Kanban : aucune valeur inventée vers « En cours », archives masquées par défaut', async () => {
    const { user } = open(
      '?vue=kanban',
      site({
        tasks: [
          task({ id: 'dalle', name: 'Dalle' }),
          task({ id: 'ancienne', name: 'Ancienne', archive_reason: 'Hors périmètre' }),
        ],
      }),
    )
    const card = await screen.findByRole('button', { name: /Dalle/ })
    expect(screen.queryByRole('button', { name: /Ancienne/ })).toBeNull()
    expect(screen.getByText('1 tâche')).toBeVisible()
    fireEvent.dragStart(card, { dataTransfer: { setData: () => undefined, effectAllowed: '' } })
    const column = screen.getByRole('region', { name: /^En cours/ })
    fireEvent.dragOver(column)
    fireEvent.drop(column)
    const dialog = within(screen.getByRole('dialog', { name: /Avancement — Dalle/ }))
    expect(dialog.getByLabelText('En %')).toHaveValue(null)
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }))
    expect(dialog.getByText('L’avancement doit être compris entre 0 et 100 %.')).toBeVisible()
    await user.click(dialog.getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(screen.getByLabelText('Afficher les tâches archivées (1)'))
    expect(screen.getByRole('button', { name: /Ancienne/ })).toBeVisible()
  })

  it('Gantt : référence, jours fériés, retard et critique se distinguent', async () => {
    const { container } = open(
      '?vue=gantt',
      site({
        actual_start_date: '2027-01-04',
        holidays: ['2027-02-10'],
        tasks: [
          task({
            id: 'dalle',
            name: 'Dalle',
            start_date: '2027-02-08',
            end_date: '2027-02-12',
            baseline_start: '2027-02-01',
            baseline_end: '2027-02-05',
            is_late: true,
          }),
        ],
      }),
    )
    const bar = await screen.findByRole('button', { name: /Dalle, du/ })
    expect(bar).toHaveClass('bg-danger-soft')
    expect(container.querySelectorAll('[data-gantt="reference"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-gantt="ferie"]')).toHaveLength(1)
    expect(screen.getByText('Référence')).toBeVisible()
    expect(screen.getByText('Échéance dépassée')).toBeVisible()
  })

  it('recalcul : confirmation, puis refus du serveur affiché', async () => {
    const { user } = open('', site(), engineerUser(), [
      http.post('/api/v1/projects/p-1/planning/recalculate', () =>
        HttpResponse.json(
          { error: { code: 'durations_missing', message: 'Durées à renseigner : Murs.' } },
          { status: 409 },
        ),
      ),
    ])
    await user.click(await screen.findByRole('button', { name: 'Outils du planning' }))
    await user.click(screen.getByRole('menuitem', { name: 'Recalculer les dates' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Recalculer' }))
    expect(await screen.findByText('Durées à renseigner : Murs.')).toBeInTheDocument()
  })

  it('client : consultation seule dans la page et dans la fiche', async () => {
    const { user } = open('?vue=pert', site({ can_manage: false }), clientUser())
    await user.click(await screen.findByRole('button', { name: /^Toiture, durée 5 j/ }))
    const sheet = screen.getByRole('dialog', { name: 'Toiture' })
    expect(within(sheet).getByRole('button', { name: 'Historique' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Outils du planning' })).not.toBeInTheDocument()
  })

  it('fiche tâche : estime une tâche éligible depuis son bouton', async () => {
    const sent: unknown[] = []
    const data = site({
      tasks: [
        task({
          id: 'beton',
          name: 'Bétonnage',
          duration_days: 5,
          target_quantity: 27,
          unit: 'm³',
          planned_workers: 6,
        }),
      ],
    })
    const { user } = open('', data, engineerUser(), [
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
      http.post('/api/v1/projects/p-1/estimates', async ({ request }) => {
        const body = (await request.json()) as { parameters: Record<string, unknown> }
        sent.push(body)
        return HttpResponse.json(
          {
            id: 'e-1',
            kind: 'task',
            task_id: 'beton',
            stage_id: 's-1',
            target_name: 'Bétonnage',
            parameters: body.parameters,
            result: {
              unit: 'm³',
              labour_hours: 96,
              duration_days: 2,
              materials: [],
              warnings: [],
              notice: 'IA',
            },
            model_version: 'ML05:abc',
            status: 'proposed',
            created_at: '2026-12-10T08:00:00Z',
            applied_at: null,
            retained: null,
          },
          { status: 201 },
        )
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Bétonnage' }))
    const sheet = await screen.findByRole('dialog', { name: 'Bétonnage' })
    const estimateButton = within(sheet).getByRole('button', { name: 'Estimer cette tâche' })
    expect(estimateButton).toBeEnabled()
    await user.click(estimateButton)
    const dialog = await screen.findByRole('dialog', { name: 'Estimation · Bétonnage' })
    expect(await within(dialog).findByText('Résultat enregistré · 2 jours')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Quantité de travaux (m³)')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Estimer la tâche' })).not.toBeInTheDocument()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      kind: 'task',
      target_id: 'beton',
      parameters: {
        task_type: 'T03',
        stage_code: 'E03',
        material_type: 'béton armé M25',
        work_quantity: 27,
        workers: 6,
        hours_per_day: 8,
      },
    })
  })

  it.each([
    [
      'parente',
      task({ id: 'murs', name: 'Murs', has_children: true, duration_days: null }),
      'Estimez plutôt ses sous-tâches.',
    ],
    [
      'démarrée',
      task({ id: 'sud', name: 'Élévation sud', status: 'en_cours', progress: 40 }),
      'Cette tâche a déjà commencé.',
    ],
    [
      'archivée',
      task({ id: 'ancienne', name: 'Ancienne', archive_reason: 'Hors périmètre' }),
      'Tâche archivée.',
    ],
    [
      'jalon',
      task({ id: 'jalon', name: 'Contrôle', duration_days: 0 }),
      'Un jalon n’a pas de durée à estimer.',
    ],
    [
      'hors travaux',
      task({ id: 'etude', name: 'Étude préalable', work_kind: 'prior_study' }),
      'Seules les tâches de travaux s’estiment.',
    ],
  ])('fiche tâche : grise l’estimation pour une tâche %s', async (_, item, reason) => {
    const data = site({
      tasks: [
        item,
        ...(item.has_children
          ? [task({ id: 'enfant', name: 'Sous-tâche', parent_id: item.id, start_date: null })]
          : []),
      ],
    })
    const { user } = open('', data)
    await user.click(await screen.findByRole('button', { name: item.name }))
    const sheet = await screen.findByRole('dialog', { name: item.name })
    expect(within(sheet).getByRole('button', { name: 'Estimer cette tâche' })).toBeDisabled()
    expect(within(sheet).getByText(reason)).toBeVisible()
  })

  it.each([
    ['ML05', 'Modèle ML05 indisponible.'],
    ['ML06', 'Modèle ML06 indisponible pour les matériaux de cette tâche.'],
  ])('fiche tâche : grise l’estimation quand %s manque', async (code, reason) => {
    const data = site({
      tasks: [task({ id: 'beton', name: 'Bétonnage', duration_days: 5 })],
    })
    const { user } = open('', data, engineerUser(), [
      http.get('/api/v1/ai/catalog', () =>
        HttpResponse.json({
          ...aiCatalog(),
          models: aiCatalog().models.map((model) =>
            model.code === code ? { ...model, available: false } : model,
          ),
        }),
      ),
    ])
    await user.click(await screen.findByRole('button', { name: 'Bétonnage' }))
    const sheet = await screen.findByRole('dialog', { name: 'Bétonnage' })
    expect(within(sheet).getByRole('button', { name: 'Estimer cette tâche' })).toBeDisabled()
    expect(within(sheet).getByText(reason)).toBeVisible()
  })

  it('fiche tâche : grise l’estimation quand le catalogue est indisponible', async () => {
    const { user } = open('', site(), engineerUser(), [
      http.get('/api/v1/ai/catalog', () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Catalogue indisponible.' } },
          { status: 404 },
        ),
      ),
    ])
    await user.click(await screen.findByRole('button', { name: 'Toiture' }))
    const sheet = await screen.findByRole('dialog', { name: 'Toiture' })
    expect(await within(sheet).findByText('L’estimation ne répond pas. Réessayez plus tard.')).toBeVisible()
    expect(within(sheet).getByRole('button', { name: 'Estimer cette tâche' })).toBeDisabled()
  })

  it('fiche tâche : masque l’estimation aux utilisateurs sans droit de création', async () => {
    for (const [user, data] of [
      [engineerUser(), site({ can_manage: false })],
      [adminUser(), site()],
    ] as const) {
      const view = open('', data, user)
      await view.user.click(await screen.findByRole('button', { name: 'Toiture' }))
      const sheet = await screen.findByRole('dialog', { name: 'Toiture' })
      expect(within(sheet).queryByRole('button', { name: 'Estimer cette tâche' })).not.toBeInTheDocument()
      view.unmount()
    }
  })

  it('formulaire d’ajout de tâche : sélectionne les paramètres automatiquement puis grise pour un jalon ou sans modèle', async () => {
    const first = open('', site())
    await first.user.click(await screen.findByRole('button', { name: 'Ajouter une tâche à Gros œuvre' }))
    const dialog = await screen.findByRole('dialog', { name: /Nouvelle tâche dans « Gros œuvre »/ })
    expect(within(dialog).queryByRole('button', { name: 'Estimation IA' })).toBeNull()
    await first.user.click(within(dialog).getByRole('button', { name: 'Plus d’options' }))
    const button = within(dialog).getByRole('button', { name: 'Estimation IA' })
    expect(await within(dialog).findByText('Ce type de tâche ne peut pas être estimé.')).toBeVisible()
    expect(button).toBeDisabled()
    await first.user.type(within(dialog).getByLabelText('Nom'), 'Bétonnage')
    expect(await within(dialog).findByText(/Indiquez la quantité prévue/)).toBeVisible()
    expect(button).toBeDisabled()
    await first.user.type(within(dialog).getByLabelText('Quantité prévue'), '12')
    await first.user.type(within(dialog).getByLabelText('Unité de mesure'), 'm²')
    expect(await within(dialog).findByText(/le modèle attend des m³/)).toBeVisible()
    expect(button).toBeDisabled()
    await first.user.clear(within(dialog).getByLabelText('Unité de mesure'))
    await first.user.type(within(dialog).getByLabelText('Unité de mesure'), 'm³')
    await waitFor(() => expect(button).toBeEnabled())
    await first.user.click(button)
    const preview = await within(dialog).findByText('Durée avec cette équipe')
    expect(preview).toBeVisible()
    expect(within(dialog).queryByLabelText('Type de tâche du modèle')).not.toBeInTheDocument()
    await first.user.click(button)
    await first.user.type(within(dialog).getByLabelText('Durée (jours ouvrés)'), '0')
    expect(await within(dialog).findByText('Un jalon n’a pas de durée à estimer.')).toBeVisible()
    expect(button).toBeDisabled()
    first.unmount()

    const second = open('', site(), engineerUser(), [
      http.get('/api/v1/ai/catalog', () =>
        HttpResponse.json({
          ...aiCatalog(),
          models: aiCatalog().models.map((model) =>
            model.code === 'ML05' ? { ...model, available: false } : model,
          ),
        }),
      ),
    ])
    await second.user.click(await screen.findByRole('button', { name: 'Ajouter une tâche à Gros œuvre' }))
    const other = await screen.findByRole('dialog', { name: /Nouvelle tâche dans « Gros œuvre »/ })
    await second.user.click(within(other).getByRole('button', { name: 'Plus d’options' }))
    expect(await within(other).findByText('Modèle ML05 indisponible.')).toBeVisible()
    expect(within(other).getByRole('button', { name: 'Estimation IA' })).toBeDisabled()
  })

  it('affiche seulement le nom avant l’ajout de tâches', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Nouvelle étape' }))
    const dialog = await screen.findByRole('dialog', { name: 'Nouvelle étape' })
    expect(within(dialog).getByLabelText('Nom de l’étape')).toBeEnabled()
    expect(within(dialog).queryByRole('button', { name: 'IA · durée' })).toBeNull()
    expect(within(dialog).queryByLabelText('Durée (jours ouvrés)')).toBeNull()
  })

  it('distingue l’écart de l’étape des alertes des tâches, même en vue filtrée', async () => {
    const data = site()
    data.stages[0] = {
      ...data.stages[0]!,
      start_date: '2027-02-01',
      end_date: '2027-02-19',
      duration_days: 15,
      variance_days: 3,
    }
    data.tasks = data.tasks.map((t) => (t.id === 'nord' ? { ...t, status: 'bloquee', is_late: true } : t))
    open('?q=Toiture', data)
    const summary = within(await screen.findByRole('row', { name: /Gros œuvre/ }))
    expect(summary.getByText('Écart sur la référence · +3 j')).toBeVisible()
    expect(summary.getByText('1 échéance dépassée')).toBeVisible()
    expect(summary.getByText('1 blocage')).toBeVisible()
    expect(summary.getByText('15 j')).toBeVisible()
    expect(await summary.findByText(/0\/4 terminées · 2 critiques/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Mur nord' })).toBeNull()
  })

  it('calendrier : affiche le mois du chantier et change de mois', async () => {
    const { user } = open('?vue=calendrier')
    expect(await screen.findByRole('heading', { name: 'février 2027' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Toiture' }).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Vue hebdomadaire' }))
    expect(screen.getByRole('button', { name: 'Semaine suivante' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Vue mensuelle' }))
    await user.click(screen.getByRole('button', { name: 'Mois suivant' }))
    expect(screen.getByRole('heading', { name: 'mars 2027' })).toBeInTheDocument()
    expect(screen.getByText('Aucune tâche ce mois-ci.')).toBeInTheDocument()
  })
})
