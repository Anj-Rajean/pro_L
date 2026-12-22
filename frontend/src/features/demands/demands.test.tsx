import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { adminUser, clientUser, demand, ENGINEER, engineerUser, renderAs, simulation } from '@/test/business'

import { DemandDetailPage } from './DemandDetailPage'
import { DemandsPage } from './DemandsPage'
import { EditDemandPage } from './EditDemandPage'
import { NewDemandPage } from './NewDemandPage'

const detailRoute = [{ path: '/demandes/:id', element: <h1>Détail</h1> }]

describe('Liste des demandes', () => {
  it('filtre par statut et propose une nouvelle demande au client', async () => {
    const statuses: (string | null)[] = []
    const { user } = renderAs(clientUser(), '/demandes', '/demandes', <DemandsPage />, [
      http.get('/api/v1/demands', ({ request }) => {
        statuses.push(new URL(request.url).searchParams.get('status'))
        return HttpResponse.json([demand()])
      }),
    ])
    expect(await screen.findByRole('link', { name: 'Maison à Ivato' })).toHaveAttribute(
      'href',
      '/demandes/dem-1',
    )
    expect(screen.getByText(/DEM-00001/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nouvelle demande' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'En cours' }))
    await waitFor(() => expect(statuses).toContain('ouvertes'))
    expect(statuses[0]).toBeNull()
  })

  it('montre le client à l’ingénieur', async () => {
    renderAs(engineerUser(), '/demandes', '/demandes', <DemandsPage />, [
      http.get('/api/v1/demands', () => HttpResponse.json([])),
    ])
    expect(await screen.findByRole('heading', { name: 'Demandes de construction' })).toBeInTheDocument()
    expect(await screen.findByText('Aucune demande')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Nouvelle demande' })).not.toBeInTheDocument()
  })
})

describe('Nouvelle demande', () => {
  it('reprend la simulation, valide puis soumet', async () => {
    let body: Record<string, unknown> = {}
    const { user, router } = renderAs(
      clientUser(),
      '/demandes/nouvelle?simulation=sim-1',
      '/demandes/nouvelle',
      <NewDemandPage />,
      [
        http.get('/api/v1/simulations', () =>
          HttpResponse.json([simulation({ surface: 140, house_model: 'Imerina' })]),
        ),
        http.post('/api/v1/demands', async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          return HttpResponse.json(demand({ id: 'dem-9' }), { status: 201 })
        }),
      ],
      detailRoute,
    )
    expect(await screen.findByLabelText(/Surface habitable/)).toHaveValue(140)
    expect(screen.getByLabelText('Titre')).toHaveValue('Maison familiale')
    expect(screen.getByLabelText('Type de maison')).toHaveValue('Imerina')
    expect(screen.getByTestId('apercu-maison')).toHaveAttribute('data-model', 'Imerina')
    const type = screen.getByLabelText('Type de maison')
    const levels = screen.getByLabelText('Nombre de niveaux')
    await user.selectOptions(levels, '3')
    await user.selectOptions(type, 'Compacte')
    expect(levels).toHaveValue('1')
    expect(levels).toBeDisabled()
    await user.selectOptions(type, 'Imerina')
    expect(levels).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(await screen.findByText('Décrivez votre projet en 20 caractères au minimum.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Description'), 'Une maison familiale sur un terrain plat.')
    await user.type(screen.getByLabelText('Adresse du terrain'), 'Lot 12')
    await user.type(screen.getByLabelText('Ville'), 'Antsirabe')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(screen.getByRole('button', { name: 'Soumettre la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/demandes/dem-9'))
    expect(body).toMatchObject({
      simulation_id: 'sim-1',
      house_model: 'Imerina',
      surface: 140,
      city: 'Antsirabe',
      land_area: null,
      budget: 108000000,
      desired_start: null,
      region: 'Analamanga',
    })
  })

  it('affiche les erreurs du serveur', async () => {
    const { user } = renderAs(clientUser(), '/demandes/nouvelle', '/demandes/nouvelle', <NewDemandPage />, [
      http.post('/api/v1/demands', () =>
        HttpResponse.json(
          { error: { code: 'too_many_requests', message: '10 demandes en cours au maximum.', fields: [] } },
          { status: 409 },
        ),
      ),
    ])
    await user.type(await screen.findByLabelText('Titre'), 'Maison')
    await user.type(screen.getByLabelText('Description'), 'Une maison familiale sur un terrain plat.')
    await user.type(screen.getByLabelText('Adresse du terrain'), 'Lot 12')
    await user.type(screen.getByLabelText('Ville'), 'Antsirabe')
    await user.type(screen.getByLabelText(/Surface du terrain/), '10')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(await screen.findByText('20 m² au minimum.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/Surface du terrain/))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(screen.getByRole('button', { name: 'Soumettre la demande' }))
    expect(await screen.findByText('10 demandes en cours au maximum.')).toBeInTheDocument()
  })
})

describe('Détail d’une demande', () => {
  it('le client annule avec un motif obligatoire', async () => {
    let reason = ''
    const { user } = renderAs(clientUser(), '/demandes/dem-1', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
      http.post('/api/v1/demands/dem-1/cancel', async ({ request }) => {
        reason = ((await request.json()) as { reason: string }).reason
        return HttpResponse.json(
          demand({ status: 'annulee', cancel_reason: reason, can_cancel: false, can_edit: false }),
        )
      }),
    ])
    expect(await screen.findByRole('link', { name: 'Modifier' })).toHaveAttribute(
      'href',
      '/demandes/dem-1/modifier',
    )
    await user.click(screen.getByRole('button', { name: 'Annuler la demande' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Annuler la demande' }))
    expect(await within(dialog).findByText('Indiquez le motif de l’annulation.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Motif'), 'Projet reporté')
    await user.click(within(dialog).getByRole('button', { name: 'Annuler la demande' }))
    expect(await screen.findByText('Demande annulée', { selector: 'p' })).toBeInTheDocument()
    expect(reason).toBe('Projet reporté')
  })

  it('l’administrateur propose un ingénieur au client', async () => {
    let assigned = ''
    const { user } = renderAs(adminUser(), '/demandes/dem-1', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand({ can_edit: false }))),
      http.get('/api/v1/matching/engineers', () =>
        HttpResponse.json([
          {
            id: ENGINEER.id,
            name: 'Hery Rabe',
            specialization: 'Structure',
            availability: 'available',
            open_requests: 2,
          },
        ]),
      ),
      http.post('/api/v1/demands/dem-1/assign', async ({ request }) => {
        assigned = ((await request.json()) as { engineer_id: string }).engineer_id
        return HttpResponse.json(demand({ status: 'soumise', engineer: null, can_edit: false }))
      }),
    ])
    const select = await screen.findByLabelText('Ingénieur')
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(2))
    expect(screen.getByRole('button', { name: 'Proposer au client' })).toBeDisabled()
    await user.selectOptions(select, ENGINEER.id)
    await user.click(screen.getByRole('button', { name: 'Proposer au client' }))
    expect(
      await screen.findByText(
        'Proposition transmise au client. Aucune prise en charge n’est encore confirmée.',
      ),
    ).toBeInTheDocument()
    expect(assigned).toBe(ENGINEER.id)
    expect(screen.getByRole('heading', { name: 'Proposer un ingénieur' })).toBeInTheDocument()
  })

  it('l’ingénieur enregistre puis valide l’étude', async () => {
    let current = demand({
      status: 'affectee',
      engineer: ENGINEER,
      can_edit: false,
      can_cancel: false,
      study_available: true,
      visit_planned_at: '2026-12-01T06:00:00Z',
    })
    const bodies: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/demandes/dem-1?onglet=etude',
      '/demandes/:id',
      <DemandDetailPage />,
      [
        http.get('/api/v1/demands/dem-1', () => HttpResponse.json(current)),
        http.put('/api/v1/demands/dem-1/study', async ({ request }) => {
          const body = (await request.json()) as Record<string, string | null>
          bodies.push(body)
          current = {
            ...current,
            status: 'etude',
            study: {
              id: 'st-1',
              visit_date: body.visit_date ?? null,
              soil_type: body.soil_type ?? null,
              site_access: null,
              observations: body.observations ?? null,
              constraints: null,
              recommendations: null,
              feasible: null,
              status: 'brouillon',
              validated_at: null,
              updated_at: '2026-12-02T08:00:00Z',
            },
          }
          return HttpResponse.json(current)
        }),
        http.post('/api/v1/demands/dem-1/study/validate', async ({ request }) => {
          bodies.push(await request.json())
          current = {
            ...current,
            status: 'faisable',
            study: current.study && {
              ...current.study,
              status: 'validee',
              feasible: true,
              validated_at: '2026-12-03T08:00:00Z',
            },
          }
          return HttpResponse.json(current)
        }),
      ],
    )
    expect(await screen.findByRole('button', { name: 'Valider : faisable' })).toBeDisabled()
    await user.type(screen.getByLabelText('Type de sol'), 'Latérite')
    await user.type(screen.getByLabelText('Observations'), 'Terrain stable')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Étude enregistrée.')).toBeInTheDocument()
    expect(bodies[0]).toMatchObject({
      soil_type: 'Latérite',
      observations: 'Terrain stable',
      constraints: null,
    })
    expect(bodies[0]).not.toHaveProperty('visit_date')
    expect(screen.queryByLabelText('Date de visite')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Valider : faisable' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Valider l’étude' }),
    )
    expect(await screen.findByText('Projet faisable')).toBeInTheDocument()
    expect(bodies[1]).toEqual({ feasible: true })
    await user.click(screen.getByRole('link', { name: 'Devis' }))
    expect(screen.getByRole('button', { name: 'Établir le devis' })).toBeInTheDocument()
  })

  it('cache l’étude et sa saisie avant la visite, même via son URL directe', async () => {
    renderAs(engineerUser(), '/demandes/dem-1?onglet=etude', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () =>
        HttpResponse.json(
          demand({
            status: 'affectee',
            engineer: ENGINEER,
            visit_planned_at: '2099-01-05T06:00:00Z',
            study_available: false,
          }),
        ),
      ),
    ])
    expect(await screen.findByText(/L’étude technique sera accessible/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Étude' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Date de visite')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Type de sol')).not.toBeInTheDocument()
  })

  it('l’ingénieur crée une version de devis et y est conduit', async () => {
    const { user, router } = renderAs(
      engineerUser(),
      '/demandes/dem-1?onglet=devis',
      '/demandes/:id',
      <DemandDetailPage />,
      [
        http.get('/api/v1/demands/dem-1', () =>
          HttpResponse.json(
            demand({
              status: 'devis',
              engineer: ENGINEER,
              can_edit: false,
              quotes: [
                {
                  id: 'q-1',
                  version: 1,
                  status: 'refuse',
                  total: 1000,
                  sent_at: '2026-12-02T08:00:00Z',
                  is_expired: false,
                },
              ],
            }),
          ),
        ),
        http.post('/api/v1/demands/dem-1/quotes', () => HttpResponse.json({ id: 'q-2' }, { status: 201 })),
      ],
      [{ path: '/devis/:id', element: <h1>Devis</h1> }],
    )
    expect(await screen.findByText('Refusé')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nouvelle version du devis' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/devis/q-2'))
  })

  it('un devis expiré laisse créer une nouvelle version', async () => {
    renderAs(engineerUser(), '/demandes/dem-1?onglet=devis', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () =>
        HttpResponse.json(
          demand({
            status: 'devis',
            engineer: ENGINEER,
            quotes: [
              { id: 'q-1', version: 1, status: 'envoye', total: 1, sent_at: null, is_expired: true },
              { id: 'q-0', version: 0, status: 'refuse', total: 1, sent_at: null, is_expired: false },
            ],
          }),
        ),
      ),
    ])
    expect(await screen.findByText('Expiré')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nouvelle version du devis' })).toBeEnabled()
  })

  it('choisit un créneau libre, gère un conflit et confirme l’annulation', async () => {
    const sent: unknown[] = []
    let current = demand({ status: 'affectee', engineer: ENGINEER })
    const at = '2027-01-05T09:30:00+03:00'
    const { user } = renderAs(
      engineerUser(),
      '/demandes/dem-1?onglet=visite',
      '/demandes/:id',
      <DemandDetailPage />,
      [
        http.get('/api/v1/demands/dem-1', () => HttpResponse.json(current)),
        http.get('/api/v1/demands/dem-1/visit/availability', () =>
          HttpResponse.json({
            server_now: '2027-01-01T06:00:00Z',
            days: [
              {
                date: '2027-01-05',
                working: true,
                bookings: [],
                slots: [
                  { starts_at: at, ends_at: '2027-01-05T11:30:00+03:00', available: true, reason: null },
                ],
              },
            ],
          }),
        ),
        http.put('/api/v1/demands/dem-1/visit', async ({ request }) => {
          const { planned_at } = (await request.json()) as { planned_at: string | null }
          sent.push(planned_at)
          if (sent.length === 1)
            return HttpResponse.json(
              { error: { code: 'visit_conflict', message: 'Vous avez déjà une visite.' } },
              { status: 409 },
            )
          current = { ...current, visit_planned_at: planned_at }
          return HttpResponse.json(current)
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: '09:30–11:30' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmer le créneau' }),
    )
    expect(await screen.findByText('Vous avez déjà une visite.')).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmer le créneau' }))
    expect(await screen.findByText('Visite enregistrée. Le client est prévenu.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Annuler la visite' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler la visite' }))
    expect(await screen.findByText('Visite annulée. Le client est prévenu.')).toBeInTheDocument()
    expect(sent).toEqual([at, at, null])
  })

  it('ouvre les coordonnées de l’ingénieur en un clic depuis le dossier', async () => {
    const { user } = renderAs(clientUser(), '/demandes/dem-1', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand({ engineer: ENGINEER }))),
      http.get('/api/v1/demands/dem-1/people/engineer', () =>
        HttpResponse.json({ ...ENGINEER, qualification: 'Ingénieur BTP', years_experience: 8 }),
      ),
    ])
    await user.click(await screen.findByRole('button', { name: /Voir l’ingénieur/ }))
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findByText('Ingénieur BTP')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: ENGINEER.email })).toHaveAttribute(
      'href',
      `mailto:${ENGINEER.email}`,
    )
  })

  it.each([
    { label: 'ingénieur', account: engineerUser(), client: true, engineer: false },
    { label: 'client', account: clientUser(), client: false, engineer: true },
    { label: 'administrateur', account: adminUser(), client: true, engineer: true },
  ])('affiche le bon interlocuteur pour le $label connecté', async ({ account, client, engineer }) => {
    renderAs(account, '/demandes/dem-1', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand({ engineer: ENGINEER }))),
    ])
    await screen.findByRole('heading', { name: 'Maison à Ivato' })
    expect(screen.queryByRole('button', { name: /Voir le client/ }) !== null).toBe(client)
    expect(screen.queryByRole('button', { name: /Voir l’ingénieur/ }) !== null).toBe(engineer)
  })

  it('reporte un rendez-vous occupé en trois clics depuis l’agenda', async () => {
    const at = '2027-01-05T10:00:00+03:00'
    let occupied = true
    const saved: unknown[] = []
    const { user } = renderAs(
      engineerUser(),
      '/demandes/dem-1?onglet=visite',
      '/demandes/:id',
      <DemandDetailPage />,
      [
        http.get('/api/v1/demands/dem-1', () =>
          HttpResponse.json(demand({ status: 'affectee', engineer: ENGINEER })),
        ),
        http.get('/api/v1/demands/dem-1/visit/availability', () =>
          HttpResponse.json({
            server_now: '2027-01-01T06:00:00Z',
            days: [
              {
                date: '2027-01-05',
                working: true,
                slots: [
                  { starts_at: at, ends_at: '2027-01-05T12:00:00+03:00', available: true, reason: null },
                ],
                bookings: occupied
                  ? [
                      {
                        request_id: 'dem-2',
                        reference: 'DEM-00002',
                        title: 'Autre maison',
                        address: 'Lot deux',
                        city: 'Antananarivo',
                        client: demand().client,
                        engineer: ENGINEER,
                        planned_at: '2027-01-05T08:00:00+03:00',
                        end_at: at,
                        completed_at: null,
                        project_id: null,
                        editable: true,
                      },
                    ]
                  : [],
              },
            ],
          }),
        ),
        http.put('/api/v1/demands/dem-2/visit', async ({ request }) => {
          saved.push(await request.json())
          occupied = false
          return HttpResponse.json(demand({ id: 'dem-2', visit_planned_at: at }))
        }),
      ],
    )
    await user.click(await screen.findByRole('button', { name: /DEM-00002/ }))
    const popup = screen.getByRole('dialog')
    expect(within(popup).getByRole('button', { name: /Voir le client/ })).toBeInTheDocument()
    expect(within(popup).queryByRole('button', { name: /Voir l’ingénieur/ })).not.toBeInTheDocument()
    await user.click(within(popup).getByRole('button', { name: /10:00/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmer le créneau' }))
    expect(await screen.findByText('Visite enregistrée. Le client est prévenu.')).toBeInTheDocument()
    expect(saved).toEqual([{ planned_at: at }])
  })

  it('montre le lien vers le projet et l’historique', async () => {
    const { user } = renderAs(clientUser(), '/demandes/dem-1', '/demandes/:id', <DemandDetailPage />, [
      http.get('/api/v1/demands/dem-1', () =>
        HttpResponse.json(
          demand({ status: 'acceptee', project_id: 'p-1', can_edit: false, can_cancel: false }),
        ),
      ),
    ])
    expect(await screen.findByRole('link', { name: /le projet de construction est créé/ })).toHaveAttribute(
      'href',
      '/projets/p-1',
    )
    await user.click(screen.getByRole('link', { name: 'Historique' }))
    expect(screen.getByText('Voahangy Randria', { exact: false, selector: 'p' })).toBeInTheDocument()
  })
})

describe('Modification d’une demande', () => {
  it('pré-remplit et enregistre', async () => {
    let body: Record<string, unknown> = {}
    const { user, router } = renderAs(
      clientUser(),
      '/demandes/dem-1/modifier',
      '/demandes/:id/modifier',
      <EditDemandPage />,
      [
        http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
        http.put('/api/v1/demands/dem-1', async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          return HttpResponse.json(demand({ rooms: 7 }))
        }),
      ],
      detailRoute,
    )
    const rooms = await screen.findByLabelText(/Nombre de pièces/)
    expect(screen.getByLabelText(/Surface du terrain/)).toHaveValue(400)
    await user.clear(rooms)
    await user.type(rooms, '7')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/demandes/dem-1'))
    expect(body).toMatchObject({ rooms: 7, land_area: 400 })
  })

  it('redirige si la demande n’est plus modifiable', async () => {
    const { router } = renderAs(
      clientUser(),
      '/demandes/dem-1/modifier',
      '/demandes/:id/modifier',
      <EditDemandPage />,
      [http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand({ can_edit: false })))],
      detailRoute,
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/demandes/dem-1'))
  })
})
