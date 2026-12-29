import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Labor, ProjectDetail } from '@/features/business/types'
import { clientUser, engineerUser, project, quote, renderAs, renderRoutesAs, task } from '@/test/business'

import { DocumentsPage } from './DocumentsPage'
import { PhotosPage } from './PhotosPage'
import { ProjectLayout } from './ProjectLayout'
import { ProjectsPage } from './ProjectsPage'
import { WorkersPage } from './WorkersPage'

let downloads: string[] = []
beforeEach(() => {
  downloads = []
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:fichier'), revokeObjectURL: vi.fn() }),
  )
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const renderTab = (tab: string, detail: () => ProjectDetail, handlers: RequestHandler[]) =>
  renderRoutesAs(
    engineerUser(),
    `/projets/p-1/${tab}`,
    [
      {
        path: '/projets/:id',
        element: <ProjectLayout />,
        children: [
          { path: 'photos', element: <PhotosPage /> },
          { path: 'ouvriers', element: <WorkersPage /> },
          { path: 'documents', element: <DocumentsPage /> },
        ],
      },
    ],
    [
      http.get('/api/v1/projects/p-1', () => HttpResponse.json(detail())),
      http.get('/api/v1/projects/p-1/critical-path', () =>
        HttpResponse.json({ missing: [], total_days: null, start_date: null, end_date: null, tasks: [] }),
      ),
      ...handlers,
    ],
  )

describe('Photos du chantier', () => {
  const photo = (id: string, task_id: string, caption: string | null, created_at: string) => ({
    id,
    task_id,
    caption,
    created_at,
  })
  const detail = project({
    can_manage: true,
    stages: [
      { id: 's-1', name: 'Gros œuvre', position: 1, progress: 0 },
      { id: 's-2', name: 'Toiture', position: 2, progress: 0 },
    ],
    tasks: [task(), task({ id: 't-2', name: 'Charpente', stage_id: 's-2' })],
  })
  const open = (tab = 'photos') => {
    let photos = [
      photo('ph-1', 't-1', 'Coulage', '2027-01-05T08:00:00Z'),
      photo('ph-2', 't-2', null, '2027-01-06T08:00:00Z'),
    ]
    // jsdom ne sait pas relire un envoi multipart : on observe le formulaire préparé.
    const sent = vi.spyOn(FormData.prototype, 'append')
    const uploads: { task: string; caption: unknown }[] = []
    const page = renderTab(tab, () => detail, [
      http.get('/api/v1/projects/p-1/photos', () => HttpResponse.json(photos)),
      http.get('/api/v1/projects/p-1/photos/:id/file', () =>
        HttpResponse.arrayBuffer(new Uint8Array([1]).buffer, { headers: { 'Content-Type': 'image/webp' } }),
      ),
      http.post('/api/v1/tasks/:id/photos', ({ params }) => {
        uploads.push({
          task: String(params.id),
          caption: sent.mock.calls.find(([key]) => key === 'caption')?.[1],
        })
        photos = [...photos, photo('ph-3', String(params.id), 'Dalle finie', '2027-01-07T08:00:00Z')]
        return HttpResponse.json(photos[2], { status: 201 })
      }),
      http.delete('/api/v1/projects/p-1/photos/:id', ({ params }) => {
        photos = photos.filter((p) => p.id !== params.id)
        return new HttpResponse(null, { status: 204 })
      }),
    ])
    const input = () => {
      const field = document.querySelector<HTMLInputElement>('input[type=file]')
      if (!field) throw new Error('champ de fichier absent')
      return field
    }
    return { ...page, uploads, input }
  }

  it('refuse une photo sans tâche, puis ajoute celle qui est complète', async () => {
    const { user, uploads, input } = open()
    const file = new File(['x'], 'dalle.png', { type: 'image/png' })
    await screen.findByRole('button', { name: 'Ajouter une photo' })
    await user.upload(input(), file)
    expect(await screen.findByText('Choisissez la tâche concernée.')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Tâche'), 'Fondations')
    const big = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'lourde.png', { type: 'image/png' })
    await user.upload(input(), big)
    expect(await screen.findByText('Photo trop lourde (8 Mo au maximum).')).toBeVisible()
    expect(uploads).toEqual([])
    await user.type(screen.getByLabelText(/Légende/), 'Dalle finie')
    await user.upload(input(), file)
    expect(await screen.findByText('Photo ajoutée.')).toBeInTheDocument()
    expect(uploads).toEqual([{ task: 't-1', caption: 'Dalle finie' }])
    expect(await screen.findByRole('button', { name: 'Agrandir : Dalle finie' })).toBeVisible()
  })

  it('filtre par étape et par tâche, puis efface les filtres', async () => {
    const { user } = open()
    await user.selectOptions(await screen.findByLabelText('Filtrer par étape'), 'Toiture')
    expect(screen.queryByText('Coulage')).toBeNull()
    expect(screen.getByRole('button', { name: 'Agrandir : Charpente' })).toBeVisible()
    expect(
      within(screen.getByLabelText('Filtrer par tâche')).queryByRole('option', { name: 'Fondations' }),
    ).toBeNull()
    await user.selectOptions(screen.getByLabelText('Filtrer par étape'), 'Toutes les étapes')
    await user.selectOptions(screen.getByLabelText('Filtrer par tâche'), 'Fondations')
    expect(screen.getByText('Coulage')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Agrandir : Charpente' })).toBeNull()
  })

  it('parcourt les photos au clavier et les télécharge', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Agrandir : Charpente' }))
    const dialog = () => within(screen.getByRole('dialog'))
    expect(dialog().getByText(/1 sur 2/)).toBeVisible()
    await user.keyboard('{ArrowRight}')
    expect(dialog().getByText(/2 sur 2/)).toBeVisible()
    await user.keyboard('{ArrowLeft}')
    await user.click(dialog().getByRole('button', { name: 'Suivante' }))
    await user.click(dialog().getByRole('button', { name: 'Précédente' }))
    expect(dialog().getByText(/1 sur 2/)).toBeVisible()
    await user.click(dialog().getByRole('button', { name: 'Télécharger' }))
    await waitFor(() => expect(downloads).toEqual(['PRJ-00001-2027-01-06-1.webp']))
  })

  it('supprime la photo d’une tâche qui n’a pas commencé', async () => {
    const { user } = open()
    const [first] = await screen.findAllByRole('button', { name: 'Supprimer la photo' })
    if (!first) throw new Error('bouton absent')
    await user.click(first)
    expect(await screen.findByText('Photo supprimée.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Agrandir : Charpente' })).toBeNull())
  })
})

describe('Ouvriers par tâche', () => {
  const mason: Labor = {
    id: 'w-1',
    task_id: 't-1',
    worker: 'Rakoto',
    qualification: 'Maçon',
    rate: 20000,
    unit: 'jour',
    planned: 5,
    actual: null,
    receipt: null,
    planned_cost: 100_000,
    actual_cost: null,
  }
  it('affecte un ouvrier, corrige son temps, puis le retire', async () => {
    let labor: Labor[] = []
    const sent: Record<string, unknown>[] = []
    const detail = () => project({ can_manage: true, labor })
    const { user } = renderTab('ouvriers', detail, [
      http.put('/api/v1/tasks/t-1/labor', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        sent.push(body)
        labor = [{ ...mason, actual: body.actual ? Number(body.actual) : null }]
        return HttpResponse.json(detail())
      }),
      http.delete('/api/v1/tasks/t-1/labor/w-1', () => {
        labor = []
        return HttpResponse.json(detail())
      }),
    ])
    await user.click(await screen.findByText('Fondations'))
    await user.click(screen.getByRole('button', { name: 'Affecter un ouvrier' }))
    await user.click(screen.getByRole('button', { name: 'Annuler' }))
    await user.click(screen.getByRole('button', { name: 'Affecter un ouvrier' }))
    await user.type(screen.getByRole('textbox', { name: /^Ouvrier/ }), 'Rakoto')
    await user.type(screen.getByLabelText(/^Qualification/), 'Maçon')
    await user.type(screen.getByLabelText(/^Tarif unitaire/), '20000')
    await user.type(screen.getByLabelText(/^Temps prévu/), '5')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText(/Rakoto · Maçon/)).toBeVisible()
    expect(screen.getByText(/À renseigner/)).toBeVisible()
    expect(sent[0]).toMatchObject({
      worker: 'Rakoto',
      unit: 'jour',
      rate: '20000',
      actual: null,
      receipt: null,
    })
    await user.click(screen.getByRole('button', { name: 'Modifier l’affectation' }))
    expect(screen.getByRole('textbox', { name: /^Ouvrier/ })).toHaveValue('Rakoto')
    await user.click(screen.getByRole('button', { name: 'Annuler' }))
    await user.click(screen.getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(screen.queryByText(/Rakoto · Maçon/)).toBeNull())
  })

  it('montre le refus du serveur', async () => {
    const { user } = renderTab('ouvriers', () => project({ can_manage: true, labor: [mason] }), [
      http.delete('/api/v1/tasks/t-1/labor/w-1', () =>
        HttpResponse.json({ code: 'conflict', message: 'Un paiement existe déjà.' }, { status: 409 }),
      ),
    ])
    await user.click(await screen.findByText('Fondations'))
    await user.click(screen.getByRole('button', { name: 'Retirer' }))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByText(/Rakoto · Maçon/)).toBeVisible()
  })
})

it('télécharge le planning depuis les documents, avec les devis transmis', async () => {
  const { user } = renderTab('documents', () => project(), [
    http.get('/api/v1/quotes', () =>
      HttpResponse.json([
        quote({ status: 'accepte', sent_at: '2026-12-04T08:00:00Z' }),
        quote({ id: 'q-2', reference: 'DEV-00001-V2', version: 2 }),
      ]),
    ),
  ])
  expect(await screen.findByRole('link', { name: 'DEV-00001-V1' })).toHaveAttribute('href', '/devis/q-1')
  expect(screen.queryByRole('link', { name: 'DEV-00001-V2' })).toBeNull()
  const csv = screen.getByRole('button', { name: 'CSV' })
  await waitFor(() => expect(csv).toBeEnabled())
  await user.click(csv)
  expect(downloads).toEqual(['planning-PRJ-00001.csv'])
})

describe('Liste des projets', () => {
  const rows = [
    project({ progress: 10, status: 'en_cours', last_activity_at: '2026-12-05T08:00:00Z' }),
    project({
      id: 'p-2',
      reference: 'PRJ-00002',
      name: 'Villa à Toamasina',
      city: 'Toamasina',
      progress: 80,
      late_tasks: 1,
      status: 'en_cours',
      created_at: '2026-12-10T08:00:00Z',
      last_activity_at: '2026-12-04T08:00:00Z',
      can_cancel: true,
      can_edit_dates: true,
    }),
  ]
  const open = (user = engineerUser(), handlers: RequestHandler[] = []) =>
    renderAs(
      user,
      '/projets',
      '/projets',
      <ProjectsPage />,
      [
        http.get('/api/v1/projects', () => HttpResponse.json(rows)),
        http.get('/api/v1/demands', () => HttpResponse.json([])),
        ...handlers,
      ],
      [{ path: '/projets/:id', element: <h1>Projet ouvert</h1> }],
    )
  const order = () =>
    screen.getAllByRole('link', { name: /^(Maison à Ivato|Villa à Toamasina)$/ }).map((a) => a.textContent)

  it('trie, cherche, filtre par ville et change d’affichage', async () => {
    const { user, router } = open()
    await screen.findByText('Villa à Toamasina')
    expect(order()).toEqual(['Maison à Ivato', 'Villa à Toamasina'])
    await user.selectOptions(screen.getByLabelText('Trier par'), 'Avancement décroissant')
    expect(order()).toEqual(['Villa à Toamasina', 'Maison à Ivato'])
    await user.selectOptions(screen.getByLabelText('Trier par'), 'Plus récents')
    expect(order()).toEqual(['Villa à Toamasina', 'Maison à Ivato'])
    await user.selectOptions(screen.getByLabelText('Localisation'), 'Toamasina')
    expect(order()).toEqual(['Villa à Toamasina'])
    await user.type(screen.getByRole('searchbox'), 'introuvable')
    await waitFor(() => expect(screen.queryByText('Villa à Toamasina')).toBeNull())
    await user.click(screen.getByRole('button', { name: /Effacer|Réinitialiser/ }))
    expect(await screen.findByText('Maison à Ivato')).toBeVisible()
    await user.click(screen.getByText('Grille'))
    expect(router.state.location.search).toContain('vue=grille')
    expect(screen.getByText(/1 échéance dépassée/)).toBeVisible()
    expect(screen.getAllByText('Budget du devis')).toHaveLength(2)
  })

  it('annule un projet avec un motif obligatoire', async () => {
    let reason: unknown
    const { user, router } = open(engineerUser(), [
      http.post('/api/v1/projects/p-2/cancel', async ({ request }) => {
        reason = await request.json()
        return HttpResponse.json({ ...rows[1], status: 'annule' })
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Annuler le projet' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Annuler PRJ-00002 ?' }))
    expect(dialog.getByRole('button', { name: 'Confirmer l’annulation' })).toBeDisabled()
    await user.type(dialog.getByLabelText(/Motif de l’annulation/), ' Terrain vendu ')
    await user.click(dialog.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(await screen.findByText(/Projet annulé/)).toBeInTheDocument()
    expect(reason).toEqual({ reason: 'Terrain vendu' })
    // Le bouton n'ouvre pas la ligne qui le contient.
    expect(router.state.location.pathname).toBe('/projets')
  })

  it('ouvre les paramètres d’un projet, puis le projet depuis sa ligne', async () => {
    const { user, router } = open(engineerUser(), [
      http.get('/api/v1/projects/p-2', () => HttpResponse.json(rows[1])),
    ])
    await user.click(await screen.findByRole('button', { name: 'Paramètres du projet' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Paramètres du projet' }))
    expect(await dialog.findByDisplayValue('Villa à Toamasina')).toBeVisible()
    await user.click(dialog.getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.click(screen.getByText(/PRJ-00001 · Antananarivo/))
    await waitFor(() => expect(router.state.location.pathname).toBe('/projets/p-1'))
  })

  it('garde le client sans action de gestion', async () => {
    renderAs(clientUser(), '/projets', '/projets', <ProjectsPage />, [
      http.get('/api/v1/projects', () => HttpResponse.json([rows[0]])),
      http.get('/api/v1/demands', () => HttpResponse.json([])),
    ])
    expect(await screen.findByText('Hery Rabe')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Annuler le projet' })).toBeNull()
  })
})
