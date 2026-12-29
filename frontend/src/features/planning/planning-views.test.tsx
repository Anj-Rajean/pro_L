import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { describe, expect, it } from 'vitest'

import type { ProjectDetail } from '@/features/business/types'
import { demand, engineerUser, project, renderAs, task } from '@/test/business'

import { PlanningPage } from './PlanningPage'

const site = (overrides: Partial<ProjectDetail> = {}) =>
  project({
    status: 'en_cours',
    can_manage: true,
    tasks: [
      task({
        id: 'dalle',
        name: 'Dalle',
        start_date: '2026-01-05',
        end_date: '2026-01-09',
        duration_days: 5,
        status: 'en_cours',
        progress: 50,
        is_late: true,
        actual_start_date: '2026-01-05',
      }),
      task({
        id: 'murs',
        name: 'Murs',
        position: 2,
        start_date: '2026-01-12',
        end_date: '2026-01-16',
        duration_days: 5,
        status: 'terminee',
        progress: 100,
        actual_start_date: '2026-01-12',
        actual_end_date: '2026-01-15',
      }),
      task({
        id: 'eau',
        name: 'Plomberie',
        position: 3,
        start_date: '2026-01-19',
        end_date: '2026-01-20',
        duration_days: 2,
        status: 'bloquee',
      }),
      task({
        id: 'visite',
        name: 'Visite finale',
        position: 4,
        start_date: '2099-01-05',
        end_date: '2099-01-05',
        duration_days: 0,
        depends_on: ['murs'],
        priority: 'urgente',
      }),
    ],
    ...overrides,
  })

function open(search: string, data = site(), handlers: RequestHandler[] = []) {
  return renderAs(
    engineerUser(),
    `/projets/p-1/planning${search}`,
    '/projets/:id/planning',
    <PlanningPage />,
    [
      http.get('/api/v1/projects/p-1', () => HttpResponse.json(data)),
      http.get('/api/v1/tasks/:id/history', () => HttpResponse.json([])),
      http.get('/api/v1/projects/p-1/critical-path', () =>
        HttpResponse.json({
          missing: [],
          total_days: 12,
          start_date: '2026-01-05',
          end_date: '2026-01-20',
          tasks: [],
        }),
      ),
      ...handlers,
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
    ],
  )
}

/** Bloc de la page qui porte ce titre. */
async function section(title: string) {
  const block = (await screen.findByRole('heading', { name: title })).closest('section')
  if (!block) throw new Error(`bloc « ${title} » absent`)
  return block
}

describe('Vue d’ensemble', () => {
  it('sépare les retards, les blocages, les jalons et les écarts de fin', async () => {
    const { user } = open('?vue=synthese')
    const late = await section('Échéances dépassées (1)')
    expect(within(late).getByText('Dalle')).toBeVisible()
    expect(within(await section('Bloquées (1)')).getByText('Plomberie')).toBeVisible()
    expect(within(await section('Jalons')).getByText('Visite finale')).toBeVisible()
    expect(screen.getByText('Rien de prévu sous 14 jours.')).toBeVisible()
    const gaps = within(screen.getByRole('table'))
    expect(gaps.getByRole('row', { name: /^Murs.*−1 j$/ })).toBeVisible()
    expect(gaps.getByRole('row', { name: /^Dalle.*Non terminée.*\+\d+ j$/ })).toBeVisible()
    await user.click(within(late).getByRole('button', { name: /Dalle/ }))
    expect(await screen.findByRole('dialog', { name: 'Dalle' })).toBeVisible()
  })

  it('n’invente pas d’avancement attendu sans dates', async () => {
    open('?vue=synthese', site({ tasks: [task({ start_date: null, end_date: null })] }))
    expect((await screen.findAllByText('À planifier')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('table')).toBeNull()
  })
})

describe('Fiche d’une tâche', () => {
  const sheet = async (name: string) => within(await screen.findByRole('dialog', { name }))

  it('ouvre chaque action permise', async () => {
    const { user } = open('?task=eau')
    let dialog = await sheet('Plomberie')
    expect(dialog.getByText('Levez le blocage pour noter l’avancement.')).toBeVisible()
    await user.click(dialog.getByRole('button', { name: 'Lever le blocage' }))
    dialog = await sheet('Lever le blocage : Plomberie')
    expect(dialog.getByLabelText(/Résolution du blocage/)).toBeVisible()
  })

  it('signale un blocage avec son motif', async () => {
    let sent: unknown
    const { user } = open('?task=dalle', site(), [
      http.put('/api/v1/tasks/dalle/blocked', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(site())
      }),
    ])
    await user.click((await sheet('Dalle')).getByRole('button', { name: 'Signaler un blocage' }))
    const dialog = await sheet('Signaler un blocage : Dalle')
    await user.click(dialog.getByRole('button', { name: 'Signaler un blocage' }))
    expect(await dialog.findByText('Indiquez le motif du blocage.')).toBeVisible()
    expect(sent).toBeUndefined()
    await user.type(dialog.getByLabelText(/Motif du blocage/), 'Ciment en rupture')
    await user.click(dialog.getByRole('button', { name: 'Signaler un blocage' }))
    await waitFor(() => expect(sent).toEqual({ blocked: true, reason: 'Ciment en rupture' }))
  })

  it('archive une tâche avec un motif, sans la supprimer', async () => {
    let sent: unknown
    const { user } = open('?task=visite', site(), [
      http.put('/api/v1/tasks/visite', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(site())
      }),
    ])
    const dialog = await sheet('Visite finale')
    expect(dialog.getByText('Après :', { exact: false })).toBeVisible()
    await user.click(dialog.getByText('Retirer du périmètre'))
    const archive = dialog.getByRole('button', { name: 'Archiver définitivement' })
    expect(archive).toBeDisabled()
    await user.type(dialog.getByLabelText('Motif de l’archivage'), 'Hors contrat')
    await user.click(archive)
    await waitFor(() =>
      expect(sent).toMatchObject({ name: 'Visite finale', stage_id: 's-1', archive_reason: 'Hors contrat' }),
    )
  })

  it('mène à la modification, aux dépendances, aux matériaux et à la suppression', async () => {
    const { user } = open(
      '?vue=synthese',
      site({
        tasks: [
          task({
            id: 'peinture',
            name: 'Peinture',
            start_date: '2026-01-05',
            end_date: '2026-01-09',
            duration_days: 5,
          }),
        ],
      }),
    )
    const start = async () => {
      const list = within(await section('En cours et à venir sous 14 jours'))
      await user.click(list.getByRole('button', { name: /Peinture/ }))
      return sheet('Peinture')
    }
    for (const [button, title] of [
      ['Modifier', /^Modifier/],
      ['Dépendances', /^Tâches préalables/],
      ['Supprimer', /^Supprimer/],
    ] as const) {
      await user.click((await start()).getByRole('button', { name: button }))
      const dialog = await screen.findByRole('dialog', { name: title })
      await user.keyboard('{Escape}')
      const close = within(dialog).queryByRole('button', { name: 'Fermer la fenêtre' })
      if (close) await user.click(close)
      await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).toBeNull())
    }
    await user.click((await start()).getByRole('button', { name: 'Ajouter un matériau' }))
    expect(await screen.findByLabelText(/Quantité prévue/)).toBeInTheDocument()
  })
})

it('chaque filtre réduit la liste et s’inscrit dans l’adresse', async () => {
  const { user, router } = open('?vue=tableau')
  await user.click(await screen.findByRole('button', { name: 'Filtres' }))
  await user.selectOptions(screen.getByLabelText('Statut'), 'bloquee')
  expect(screen.getByText('1 sur 4 tâches')).toBeVisible()
  await user.selectOptions(screen.getByLabelText('Statut'), '')
  await user.selectOptions(screen.getByLabelText('Étape'), 's-1')
  expect(screen.getByText('4 tâches')).toBeVisible()
  await user.click(screen.getByLabelText('Échéances dépassées uniquement'))
  expect(screen.getByText('1 sur 4 tâches')).toBeVisible()
  await user.click(screen.getByLabelText('Échéances dépassées uniquement'))
  await user.click(screen.getByRole('button', { name: 'Plus de filtres' }))
  await user.selectOptions(screen.getByLabelText('Priorité'), 'urgente')
  expect(screen.getByText('1 sur 4 tâches')).toBeVisible()
  await user.selectOptions(screen.getByLabelText('Priorité'), '')
  await user.click(screen.getByLabelText('Masquer les tâches terminées'))
  expect(screen.getByText('3 sur 4 tâches')).toBeVisible()
  await user.click(screen.getByLabelText('Critiques uniquement'))
  await user.click(screen.getByLabelText('Masquer les sous-tâches'))
  fireEvent.change(screen.getByLabelText('À partir du'), { target: { value: '2026-01-06' } })
  fireEvent.change(screen.getByLabelText('Jusqu’au'), { target: { value: '2026-01-19' } })
  const query = new URLSearchParams(router.state.location.search)
  expect(Object.fromEntries(query)).toMatchObject({
    etape: 's-1',
    finies: '0',
    critiques: '1',
    sous: '0',
    du: '2026-01-06',
    au: '2026-01-19',
  })
  await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
  expect(screen.getByText('4 tâches')).toBeVisible()
})
