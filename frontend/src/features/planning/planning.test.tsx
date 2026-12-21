import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { CriticalTask, ProjectDetail, Task } from '@/features/business/types'
import { clientUser, engineerUser, project, renderAs, task } from '@/test/business'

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
    ])

  it('garde les filtres en changeant de vue et les réinitialise', async () => {
    const { user, router } = open('?vue=tableau')
    await user.type(await screen.findByRole('searchbox', { name: 'Rechercher une tâche' }), 'toit')
    expect(screen.queryByRole('button', { name: 'Mur nord' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Kanban' }))
    expect(router.state.location.search).toBe('?vue=kanban&q=toit')
    expect(screen.getByText('1 sur 5 tâches')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    expect(router.state.location.search).toBe('?vue=kanban')
    expect(screen.getByRole('button', { name: /Mur nord/ })).toBeInTheDocument()
  })

  it('conserve la recherche en passant du tableau aux estimations et distingue les exports', async () => {
    const { user, router } = open('?q=toit')
    await user.click(await screen.findByRole('button', { name: 'Exporter' }))
    expect(screen.getByRole('menuitem', { name: 'Planning filtré (CSV)' })).toBeVisible()
    expect(screen.getByRole('menuitem', { name: 'Relevés vérifiés (JSON)' })).toBeVisible()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('link', { name: 'Estimations IA' }))
    expect(router.state.location.search).toBe('?q=toit&vue=estimations')
    expect(await screen.findByText('Aucune estimation enregistrée pour ce projet.')).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'Tableau' }))
    expect(screen.getByRole('searchbox')).toHaveValue('toit')
    expect(screen.getByRole('button', { name: 'Toiture' })).toBeVisible()
  })

  it('ne propose au client ni les estimations ni les relevés, même avec un lien direct', async () => {
    const { user } = open('?vue=estimations', site({ can_manage: false }), clientUser())
    expect(await screen.findByRole('link', { name: 'Tableau' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Estimations IA' })).toBeNull()
    expect(screen.queryByText('Estimations des tâches et étapes')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Exporter' }))
    expect(screen.getByRole('menuitem', { name: 'Planning (CSV)' })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: /Relevés/ })).toBeNull()
  })

  it('replie puis déplie toutes les étapes et ouvre une sous-tâche', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Tout replier' }))
    expect(screen.queryByRole('button', { name: 'Toiture' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tout déplier' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une sous-tâche à Toiture' }))
    expect(screen.getByRole('dialog', { name: /Sous-tâche de « Toiture »/ })).toBeInTheDocument()
  })

  it('ouvre la prédiction IA depuis une sous-tâche et exclut la tâche parente', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Prédiction IA pour Mur nord' }))
    expect(screen.getByRole('dialog', { name: 'Estimation · Mur nord' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Prédiction IA pour Murs', hidden: true })).toBeNull()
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
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))
    dropOn(/^Bloquée/)
    await user.click(screen.getByRole('button', { name: 'Signaler le blocage' }))
    expect(screen.getByText('Indiquez le motif du blocage.')).toBeInTheDocument()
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
    await user.click(await screen.findByRole('button', { name: 'Recalculer' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Recalculer' }))
    expect(await screen.findByText('Durées à renseigner : Murs.')).toBeInTheDocument()
  })

  it('client : consultation seule dans la page et dans la fiche', async () => {
    const { user } = open('?vue=pert', site({ can_manage: false }), clientUser())
    await user.click(await screen.findByRole('button', { name: /^Toiture, durée 5 j/ }))
    const sheet = screen.getByRole('dialog', { name: 'Toiture' })
    expect(within(sheet).getByRole('button', { name: 'Historique' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recalculer' })).not.toBeInTheDocument()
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
