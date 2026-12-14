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
    await user.click(screen.getByRole('button', { name: 'Retirer la ligne 1' }))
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
        // Illustration de la maison décrite par la demande, à côté du total.
        http.get('/api/v1/demands/dem-1', () => HttpResponse.json(demand())),
        http.post('/api/v1/quotes/q-1/respond', async ({ request }) => {
          decision = ((await request.json()) as { decision: string }).decision
          return HttpResponse.json({ ...sentQuote, status: 'accepte', can_respond: false, project_id: 'p-1' })
        }),
      ],
      [{ path: '/projets/:id', element: <h1>Projet</h1> }],
    )
    expect(await screen.findAllByText('16 282 500 Ar')).toHaveLength(3) // ligne, lot et total
    expect(await screen.findByText('Illustration indicative')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accepter le devis' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Accepter le devis' })
    expect(within(dialog).getByText('DEV-00001-V1')).toBeInTheDocument()
    expect(within(dialog).getAllByText('16 282 500 Ar')).toHaveLength(2)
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
    expect(await within(dialog).findByText('Précisez les modifications souhaitées.')).toBeInTheDocument()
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
    await user.click(screen.getByRole('link', { name: 'Acceptés' }))
    expect(screen.queryByText(/DEV-00001-V1/)).not.toBeInTheDocument()
    expect(screen.getByText(/DEV-00002-V1/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Refusés' }))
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
    const table = await screen.findByRole('table', { name: 'Différences entre les versions 1 et 2' })
    expect(within(table).getByRole('row', { name: /Maçonnerie de briques Modifiée/ })).toHaveTextContent(
      '−9 782 500 Ar',
    )
    expect(within(table).getByRole('row', { name: /Peinture Ajoutée/ })).toHaveTextContent('+3 500 000 Ar')
    expect(screen.getByText('Réduire les murs')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Version 1' }))
    expect(await screen.findByText('Une version plus récente existe')).toBeInTheDocument()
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
  await user.click(await screen.findByRole('button', { name: 'Conditions et montants' }))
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
