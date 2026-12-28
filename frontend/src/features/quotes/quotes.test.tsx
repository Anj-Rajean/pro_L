import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { clientUser, demand, engineerUser, quote, renderAs } from '@/test/business'

import { lineAmount } from './amounts'
import { QuoteDetailPage } from './QuoteDetailPage'
import { QuotesPage } from './QuotesPage'

const SERVICES = [
  {
    id: 'svc-1',
    designation: 'Couverture en tôle',
    category: 'Toiture',
    unit: 'm²',
    unit_price: 48000.55,
    active: true,
  },
]

describe('Montant des lignes (RG08)', () => {
  it('arrondit au centime comme le serveur', () => {
    expect(lineAmount(250.5, 65000)).toBe(16_282_500)
    expect(lineAmount(130, 48000.55)).toBe(6_240_071.5)
    expect(lineAmount(Number.NaN, 10)).toBe(0)
  })
})

describe('Éditeur de devis (ingénieur)', () => {
  it('calcule le total en direct, enregistre puis transmet', async () => {
    let current = quote({ can_edit: true })
    let saved: Record<string, unknown> = {}
    let sent = false
    const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
      http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
      http.get('/api/v1/services', () => HttpResponse.json(SERVICES)),
      http.put('/api/v1/quotes/q-1', async ({ request }) => {
        saved = (await request.json()) as Record<string, unknown>
        current = { ...current, total: 22_522_571.5 }
        return HttpResponse.json(current)
      }),
      http.post('/api/v1/quotes/q-1/send', () => {
        sent = true
        current = { ...current, status: 'envoye', can_edit: false, sent_at: '2026-12-04T08:00:00Z' }
        return HttpResponse.json(current)
      }),
    ])
    expect(await screen.findByText('Total : 16 282 500 Ar', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    const line2 = screen.getAllByRole('listitem').find((li) => within(li).queryByText('Ligne 2'))
    if (!line2) throw new Error('ligne 2 absente')
    await user.click(within(line2).getByRole('button', { name: 'Plus d’options' }))
    await waitFor(() => expect(within(line2).getAllByRole('option').length).toBeGreaterThan(1))
    await user.selectOptions(within(line2).getByLabelText('Prestation du catalogue'), 'svc-1')
    expect(within(line2).getByLabelText('Désignation')).toHaveValue('Couverture en tôle')
    await user.clear(within(line2).getByLabelText('Quantité'))
    await user.type(within(line2).getByLabelText('Quantité'), '130')
    // L’aperçu conserve les centimes comme le PDF.
    expect(screen.getByText('Total : 22 522 571,5 Ar', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transmettre au client' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Devis enregistré.')).toBeInTheDocument()
    expect(saved).toMatchObject({
      valid_until: '2099-01-01',
      notes: null,
      lines: [
        { designation: 'Maçonnerie de briques', quantity: 250.5, unit_price: 65000, service_id: null },
        {
          designation: 'Couverture en tôle',
          unit: 'm²',
          quantity: 130,
          unit_price: 48000.55,
          service_id: 'svc-1',
        },
      ],
    })
    await user.click(screen.getByRole('button', { name: 'Transmettre au client' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Transmettre' }))
    expect(await screen.findByText('En attente de réponse')).toBeInTheDocument()
    expect(sent).toBe(true)
  })

  it('refuse une quantité nulle et retire une ligne', async () => {
    const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
      http.get('/api/v1/quotes/q-1', () => HttpResponse.json(quote({ can_edit: true }))),
      http.get('/api/v1/services', () => HttpResponse.json([])),
    ])
    const qty = await screen.findByLabelText('Quantité')
    await user.clear(qty)
    await user.type(qty, '0')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Quantité positive.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Actions de la ligne 1' }))
    await user.click(screen.getByRole('menuitem', { name: 'Retirer la ligne' }))
    expect(screen.getByLabelText('Quantité')).toBeInTheDocument()
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Supprimer la prestation' }),
    )
    expect(screen.queryByLabelText('Quantité')).toBeNull()
    expect(screen.getByText('Total : 0 Ar', { exact: false })).toBeInTheDocument()
  })
})

describe('Réponse du client (RG09, RG10)', () => {
  const sentQuote = quote({ status: 'envoye', can_respond: true, sent_at: '2026-12-04T08:00:00Z' })

  it('accepte et rejoint le projet créé', async () => {
    let decision = ''
    const { user, router } = renderAs(
      clientUser(),
      '/devis/q-1',
      '/devis/:id',
      <QuoteDetailPage />,
      [
        http.get('/api/v1/quotes/q-1', () => HttpResponse.json(sentQuote)),
        // Illustration de la maison décrite par la demande, dans « Le projet ».
        http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
        http.post('/api/v1/quotes/q-1/respond', async ({ request }) => {
          decision = ((await request.json()) as { decision: string }).decision
          return HttpResponse.json({ ...sentQuote, status: 'accepte', can_respond: false, project_id: 'p-1' })
        }),
      ],
      [{ path: '/projets/:id', element: <h1>Projet</h1> }],
    )
    expect(await screen.findAllByText('16 282 500 Ar')).toHaveLength(2) // Ligne et total, sans sous-total pour un lot unique.
    await user.click(screen.getByRole('button', { name: 'Le projet' }))
    expect(await screen.findByText('Illustration indicative')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accepter le devis' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Accepter le devis' })
    expect(within(dialog).getByText('DEV-00001-V1')).toBeInTheDocument()
    expect(within(dialog).getByText('16 282 500 Ar')).toBeVisible()
    expect(confirm).toBeDisabled()
    await user.click(within(dialog).getByLabelText(/J’ai lu ce devis/))
    await user.click(confirm)
    await waitFor(() => expect(router.state.location.pathname).toBe('/projets/p-1'))
    expect(decision).toBe('accepter')
  })

  it('exige un commentaire pour une révision', async () => {
    let body: Record<string, unknown> = {}
    const { user } = renderAs(clientUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
      http.get('/api/v1/quotes/q-1', () => HttpResponse.json(sentQuote)),
      http.post('/api/v1/quotes/q-1/respond', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ ...sentQuote, status: 'revision_demandee', can_respond: false })
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Demander une révision' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer la demande' }))
    expect(await within(dialog).findByText('Dites ce que vous voulez changer.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Modifications souhaitées'), 'Moins cher')
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer la demande' }))
    expect(await screen.findByText('Révision demandée')).toBeInTheDocument()
    expect(body).toEqual({ decision: 'reviser', comment: 'Moins cher' })
  })

  it('signale un devis expiré', async () => {
    renderAs(clientUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
      http.get('/api/v1/quotes/q-1', () =>
        HttpResponse.json({ ...sentQuote, is_expired: true, can_respond: false }),
      ),
    ])
    expect(await screen.findByText(/Ce devis a expiré/)).toBeInTheDocument()
    expect(screen.getByText('Expiré')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accepter le devis' })).not.toBeInTheDocument()
  })
})

describe('Export PDF', () => {
  it('télécharge le PDF généré par le serveur', async () => {
    const created = vi.fn<(blob: Blob) => string>(() => 'blob:devis')
    const revoked = vi.fn()
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    let auth = ''
    const { user } = renderAs(clientUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
      http.get('/api/v1/quotes/q-1', () =>
        HttpResponse.json(quote({ status: 'envoye', sent_at: '2026-12-04T08:00:00Z' })),
      ),
      http.get('/api/v1/quotes/q-1/pdf', ({ request }) => {
        auth = request.headers.get('Authorization') ?? ''
        return new HttpResponse('%PDF-1.4', { headers: { 'Content-Type': 'application/pdf' } })
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Télécharger le PDF' }))
    await waitFor(() => expect(click).toHaveBeenCalled())
    const anchor = click.mock.contexts[0] as HTMLAnchorElement
    expect(anchor.download).toMatch(/^DEV-.*\.pdf$/)
    expect(created.mock.calls[0]?.[0].type).toBe('application/pdf')
    expect(revoked).toHaveBeenCalledWith('blob:devis')
    expect(auth).toMatch(/^Bearer /)
    click.mockRestore()
  })

  it('signale une erreur de téléchargement', async () => {
    const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
      http.get('/api/v1/quotes/q-1', () => HttpResponse.json(quote({ can_edit: true }))),
      http.get('/api/v1/services', () => HttpResponse.json(SERVICES)),
      http.get('/api/v1/quotes/q-1/pdf', () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'Devis introuvable.' } }, { status: 404 }),
      ),
    ])
    await user.click(await screen.findByRole('button', { name: 'Documents' }))
    const pdf = await screen.findByRole('button', { name: 'Télécharger le PDF' })
    // Un brouillon s'exporte (pour relecture) mais ne s'imprime pas depuis la page.
    expect(screen.queryByRole('button', { name: 'Imprimer' })).not.toBeInTheDocument()
    await user.click(pdf)
    expect(await screen.findByText('Devis introuvable.')).toBeInTheDocument()
  })
})

describe('Liste des devis', () => {
  it('filtre les devis et ouvre celui qui attend une réponse', async () => {
    const { user } = renderAs(clientUser(), '/devis', '/devis', <QuotesPage />, [
      http.get('/api/v1/quotes', () =>
        HttpResponse.json([
          quote({ status: 'envoye' }),
          quote({
            id: 'q-2',
            reference: 'DEV-00002-V1',
            request_title: 'Maison à Ambohidratrimo',
            status: 'accepte',
          }),
        ]),
      ),
    ])
    expect(await screen.findByRole('link', { name: 'Examiner le devis' })).toHaveAttribute(
      'href',
      '/devis/q-1',
    )
    expect(screen.getByRole('heading', { name: 'Mes devis' })).toBeInTheDocument()
    expect(screen.getByText(/DEV-00001-V1/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Nouveau devis/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /^Acceptés/ }))
    expect(screen.queryByText(/DEV-00001-V1/)).not.toBeInTheDocument()
    expect(screen.getByText(/DEV-00002-V1/)).toBeInTheDocument()
    // Aucun devis refusé : ce filtre n’est pas proposé.
    expect(screen.queryByRole('link', { name: /^Refusés/ })).not.toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Rechercher un devis' }), 'introuvable')
    await user.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }))
    expect(screen.getByText(/DEV-00001-V1/)).toBeInTheDocument()
  })

  it('compare les versions ; une ancienne version ne s’accepte plus', async () => {
    const [line] = quote().lines
    if (!line) throw new Error('ligne absente')
    const v1 = quote({ status: 'revision_demandee', client_comment: 'Réduire les murs' })
    const v2 = quote({
      id: 'q-2',
      reference: 'DEV-00001-V2',
      version: 2,
      status: 'envoye',
      can_respond: true,
      total: 10_000_000,
      lines: [
        { ...line, quantity: 100, amount: 6_500_000 },
        { ...line, id: 'l-9', designation: 'Peinture', category: 'Finitions', amount: 3_500_000 },
      ],
    })
    const handlers = [
      http.get('/api/v1/quotes', () => HttpResponse.json([v1, v2])),
      http.get('/api/v1/quotes/:id', ({ params }) => HttpResponse.json(params.id === 'q-1' ? v1 : v2)),
    ]
    const { user } = renderAs(clientUser(), '/devis/q-2', '/devis/:id', <QuoteDetailPage />, handlers)
    await user.click(await screen.findByRole('button', { name: 'Historique' }))
    const table = await screen.findByRole('table', { name: 'Différences entre les versions 1 et 2' })
    expect(within(table).getByRole('row', { name: /Maçonnerie de briques Modifiée/ })).toHaveTextContent(
      '−9 782 500 Ar',
    )
    expect(within(table).getByRole('row', { name: /Peinture Ajoutée/ })).toHaveTextContent('+3 500 000 Ar')
    expect(screen.getByText('Réduire les murs')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Version 1' }))
    expect(await screen.findByText('Il existe une version plus récente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accepter le devis' })).not.toBeInTheDocument()
  })
})

it('prépare les conditions financières et conserve les lignes entre les vues', async () => {
  let saved: Record<string, unknown> = {}
  const current = quote({ can_edit: true })
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
    http.get('/api/v1/services', () => HttpResponse.json([])),
    http.put('/api/v1/quotes/q-1', async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ ...current, ...saved })
    }),
  ])
  await user.click(await screen.findByRole('button', { name: 'Conditions' }))
  await user.clear(screen.getByLabelText('TVA (%)'))
  await user.type(screen.getByLabelText('TVA (%)'), '17.5')
  await user.click(screen.getByRole('button', { name: 'Aperçu' }))
  expect(screen.getByText('Total TTC')).toBeInTheDocument()
  expect(screen.getByText('Maçonnerie de briques')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() =>
    expect(saved).toMatchObject({ tax_rate: 17.5, lines: [{ designation: 'Maçonnerie de briques' }] }),
  )
})

it('chiffre une prestation libre et une peinture remisée, puis enregistre automatiquement', async () => {
  let saved: unknown
  const current = quote({ can_edit: true, lines: [] })
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
    http.get('/api/v1/services', () => HttpResponse.json([])),
    http.put('/api/v1/quotes/q-1', async ({ request }) => {
      saved = await request.json()
      return HttpResponse.json({ ...current, ...(saved as object) })
    }),
  ])
  await user.click(await screen.findByRole('button', { name: 'Ajouter une ligne' }))
  await user.click(screen.getByRole('button', { name: 'Plus d’options' }))
  for (const [label, value] of Object.entries({
    Désignation: 'Peinture intérieure',
    Unité: 'm²',
    Quantité: '180',
    'Prix unitaire (Ar)': '25000',
    'Remise ligne': '10',
  })) {
    const field = screen.getByLabelText(label)
    await user.clear(field)
    await user.paste(value)
  }
  // Repliée, une remise reste annoncée.
  expect(screen.getByRole('button', { name: 'Plus d’options · remise de 10 %' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
  const line = within(screen.getByText('Ligne 2').closest('li')!)
  await user.type(line.getByLabelText('Désignation'), 'Niche sur mesure')
  await user.clear(line.getByLabelText('Unité'))
  await user.type(line.getByLabelText('Unité'), 'forfait')
  await user.type(line.getByLabelText('Quantité'), '1')
  await user.type(line.getByLabelText('Prix unitaire (Ar)'), '250000')
  expect(screen.getByText('Total : 4 300 000 Ar', { exact: false })).toBeVisible()
  await waitFor(
    () =>
      expect(saved).toMatchObject({
        lines: [
          { discount_kind: 'percent', discount_value: 10 },
          { service_id: null, unit: 'forfait', quantity: 1 },
        ],
      }),
    { timeout: 3500 },
  )
})

it('laisse compléter le prix d’une fourniture et conserve les lignes manuelles après relance', async () => {
  const current = quote({ can_edit: true })
  const prediction = (quantity: number) => ({
    id: 'p' + String(quantity),
    created_at: current.created_at,
    result: {
      warnings: [],
      cost_mga: 500000,
      duration_total_days: 5,
      quantities: [{ label: 'Peinture', code: 'paint', quantity, unit: 'L' }],
    },
  })
  const history = [prediction(36)]
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
    http.get('/api/v1/services', () => HttpResponse.json([])),
    http.get('/api/v1/ai/catalog', () => new HttpResponse(null, { status: 503 })),
    http.get('/api/v1/quotes/q-1/predictions', () => HttpResponse.json(history)),
    http.post('/api/v1/quotes/q-1/predictions', () => {
      history.unshift(prediction(38))
      return HttpResponse.json(history[0])
    }),
    http.put('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
  ])
  const open = () => user.click(screen.getByRole('button', { name: 'Comparer les estimations' }))
  await screen.findByLabelText('Désignation')
  await open()
  await user.click(await screen.findByRole('checkbox', { name: /Peinture/ }))
  await user.click(screen.getByRole('button', { name: /Appliquer la sélection/ }))
  expect(screen.getAllByLabelText('Prix unitaire (Ar)')[1]).toHaveValue(null)
  const qty = screen.getAllByLabelText('Quantité')[1]!
  await user.clear(qty)
  await user.type(qty, '40')
  await open()
  await user.click(await screen.findByText('Relancer les prédictions'))
  expect(await screen.findByText(/Écart -2/)).toBeVisible()
  expect(qty).toHaveValue(40)
  await user.click(screen.getByRole('checkbox', { name: /Peinture/ }))
  await user.click(screen.getByRole('button', { name: /Appliquer la sélection/ }))
  expect(screen.getAllByLabelText('Quantité')[1]).toHaveValue(38)
  expect(screen.getByDisplayValue('Maçonnerie de briques')).toBeVisible()
})

it('demande une révision sans retirer l’offre active', async () => {
  const current = quote({ status: 'envoye', can_revise: true, can_withdraw: true })
  let body: unknown
  const { user, router } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
    http.get('/api/v1/quotes/:id', () => HttpResponse.json(current)),
    http.post('/api/v1/demands/dem-1/quotes', async ({ request }) => {
      body = await request.json()
      return HttpResponse.json(quote({ id: 'q-2' }))
    }),
  ])
  await user.click(await screen.findByText('Créer une nouvelle version'))
  await waitFor(() => expect(router.state.location.pathname).toBe('/devis/q-2'))
  expect(body).toEqual({ copy_previous: true, revision: true })
})

it('demande une confirmation pour accepter un avenant et actualise le total', async () => {
  const amendment = {
    id: 'a-1',
    description: 'Étagère',
    amount_ht: 150000,
    proposed_end: null,
    status: 'envoye',
    created_at: quote().created_at,
    responded_at: null,
  } as const
  const current = quote({
    status: 'accepte',
    can_answer_amendment: true,
    amendments: [amendment],
    revised_total_ht: 4300000,
    total: 4300000,
  })
  let body: unknown
  const { user } = renderAs(clientUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
    http.post('/api/v1/quotes/q-1/amendments/respond', async ({ request }) => {
      body = await request.json()
      return HttpResponse.json({
        ...current,
        can_answer_amendment: false,
        amendments: [{ ...amendment, status: 'accepte' }],
        revised_total_ht: 4450000,
        revised_total_ttc: 4450000,
      })
    }),
  ])
  await user.click(await screen.findByText('Accepter l’avenant'))
  expect(body).toBeUndefined()
  await user.click(await screen.findByText('Confirmer la décision'))
  expect(await screen.findByText(/Total avec avenants acceptés · 4 450 000/)).toBeVisible()
  expect(body).toEqual({ amendment_id: 'a-1', decision: 'accepter' })
  expect(screen.getByText('Devis initial · 4 300 000 Ar TTC')).toBeVisible()
})

describe('Priorités des devis', () => {
  it('place les révisions en tête et trie les montants avec les avenants', async () => {
    const rows = [
      quote({ id: 'a', reference: 'DEV-A', status: 'accepte', total: 100, revised_total_ttc: 400 }),
      quote({ id: 'b', reference: 'DEV-B', status: 'brouillon', review_state: 'pret', total: 300 }),
      quote({ id: 'c', reference: 'DEV-C', status: 'revision_demandee', total: 200 }),
    ]
    const { user } = renderAs(engineerUser(), '/devis?page=3', '/devis', <QuotesPage />, [
      http.get('/api/v1/quotes', () => HttpResponse.json(rows)),
    ])
    await screen.findByRole('list', { name: 'Devis' })
    const order = () => screen.getAllByRole('article').map((row) => /DEV-[A-Z]/.exec(row.textContent)?.[0])
    expect(order()).toEqual(['DEV-C', 'DEV-B', 'DEV-A'])
    await user.selectOptions(screen.getByLabelText('Trier les devis'), 'montant')
    expect(order()).toEqual(['DEV-A', 'DEV-B', 'DEV-C'])
    await user.selectOptions(screen.getByLabelText('Statut du devis'), 'prets')
    expect(order()).toEqual(['DEV-B'])
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    expect(order()).toEqual(['DEV-C', 'DEV-B', 'DEV-A'])
  })

  it('donne la priorité aux avenants à examiner côté client', async () => {
    renderAs(clientUser(), '/devis', '/devis', <QuotesPage />, [
      http.get('/api/v1/quotes', () =>
        HttpResponse.json([
          quote({ id: 'a', reference: 'DEV-A', status: 'envoye', is_expired: true }),
          quote({ id: 'b', reference: 'DEV-B', status: 'accepte', can_answer_amendment: true }),
        ]),
      ),
    ])
    expect((await screen.findAllByRole('article'))[0]).toHaveTextContent('DEV-B')
    expect(screen.queryByRole('link', { name: 'Vérification interne' })).toBeNull()
  })
})

it('protège le dernier lot et demande confirmation avant de supprimer un brouillon', async () => {
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(quote({ can_edit: true }))),
    http.get('/api/v1/services', () => HttpResponse.json(SERVICES)),
  ])
  await user.click(await screen.findByRole('button', { name: /Actions du lot/ }))
  expect(screen.getByRole('menuitem', { name: 'Supprimer le lot' })).toBeDisabled()
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Actions du brouillon' }))
  await user.click(screen.getByRole('menuitem', { name: 'Supprimer le brouillon' }))
  expect(await screen.findByText('Supprimer ce brouillon ?')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(screen.getByRole('button', { name: 'Actions du brouillon' })).toBeVisible()
})
