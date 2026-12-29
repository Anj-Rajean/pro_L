import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'

import type { Quote } from '@/features/business/types'
import { engineerUser, quote, renderAs } from '@/test/business'

import { QuoteDetailPage } from './QuoteDetailPage'

const SERVICES = [
  {
    id: 'svc-1',
    designation: 'Couverture en tôle',
    category: 'Toiture',
    unit: 'm²',
    unit_price: 48000,
    active: true,
  },
  {
    id: 'svc-2',
    designation: 'Peinture intérieure',
    category: 'Finitions',
    unit: 'm²',
    unit_price: 9000,
    active: true,
  },
]
const line = (id: string, category: string, designation: string, position: number) => ({
  id,
  service_id: null,
  position,
  category,
  designation,
  unit: 'm²',
  quantity: 10,
  unit_price: 1000,
  amount: 10_000,
})

function open(overrides: Partial<Quote> = {}) {
  const saved: { lines: { designation: string; category: string }[] }[] = []
  const draft = quote({
    can_edit: true,
    total: 30_000,
    lines: [
      line('l-1', 'Murs', 'Briques', 1),
      line('l-2', 'Murs', 'Enduit', 2),
      line('l-3', 'Toit', 'Tôles', 3),
    ],
    ...overrides,
  })
  const page = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(draft)),
    http.get('/api/v1/services', () => HttpResponse.json(SERVICES)),
    http.put('/api/v1/quotes/q-1', async ({ request }) => {
      saved.push((await request.json()) as (typeof saved)[number])
      return HttpResponse.json(draft)
    }),
  ])
  const menu = async (label: string | RegExp, item: string) => {
    await page.user.click(await screen.findByRole('button', { name: label }))
    await page.user.click(screen.getByRole('menuitem', { name: item }))
  }
  const names = () => screen.getAllByLabelText('Désignation').map((i) => (i as HTMLInputElement).value)
  const save = async () => {
    await page.user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    await waitFor(() => expect(saved.length).toBeGreaterThan(0))
    return saved.at(-1)?.lines.map((l) => `${l.category}:${l.designation}`)
  }
  return { ...page, menu, names, save }
}

it('ajoute, renomme et ordonne les lots en gardant leurs lignes', async () => {
  const { user, menu, save } = open()
  await user.click(await screen.findByRole('button', { name: 'Ajouter un lot' }))
  await user.type(screen.getByLabelText('Nom du lot'), 'murs')
  expect(screen.getByText('Ce lot existe déjà.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Valider le nom' })).toBeDisabled()
  await user.clear(screen.getByLabelText('Nom du lot'))
  await user.type(screen.getByLabelText('Nom du lot'), 'Piscine{Enter}')
  expect(screen.getByLabelText('Lot actif')).toHaveDisplayValue('3. Piscine')
  await menu('Actions du lot Piscine', 'Monter')
  expect(screen.getByLabelText('Lot actif')).toHaveDisplayValue('2. Piscine')
  await menu('Actions du lot Piscine', 'Descendre')
  expect(screen.getByLabelText('Lot actif')).toHaveDisplayValue('3. Piscine')

  await user.selectOptions(screen.getByLabelText('Lot actif'), 'Murs')
  await menu('Actions du lot Murs', 'Renommer')
  await user.clear(screen.getByLabelText('Nom du lot'))
  await user.type(screen.getByLabelText('Nom du lot'), 'Élévation')
  await user.click(screen.getByRole('button', { name: 'Valider le nom' }))
  expect(screen.getByLabelText('Lot actif')).toHaveDisplayValue('1. Élévation')
  expect(await save()).toEqual(['Élévation:Briques', 'Élévation:Enduit', 'Toit:Tôles'])
})

it('duplique un lot avec ses lignes, puis le supprime après confirmation', async () => {
  const { user, menu, save } = open()
  await menu('Actions du lot Murs', 'Dupliquer')
  expect(screen.getByLabelText('Lot actif')).toHaveDisplayValue('3. Murs (2)')
  await menu('Actions du lot Murs (2)', 'Supprimer le lot')
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(/Le lot « Murs \(2\) » et ses 2 prestations/)).toBeVisible()
  await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
  expect(screen.getByLabelText('Lot actif')).toHaveDisplayValue('1. Murs')
  await user.click(screen.getByRole('button', { name: 'Actions du lot Toit', hidden: true }))
  await user.click(screen.getByRole('menuitem', { name: 'Supprimer le lot', hidden: true }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Supprimer' }))
  expect(await save()).toEqual(['Murs:Briques', 'Murs:Enduit'])
})

it('déplace et duplique une ligne par son menu', async () => {
  const { menu, names, save } = open()
  await menu('Actions de la ligne 1', 'Descendre')
  expect(names()).toEqual(['Enduit', 'Briques', 'Tôles'])
  await menu('Actions de la ligne 2', 'Monter')
  expect(names()).toEqual(['Briques', 'Enduit', 'Tôles'])
  await menu('Actions de la ligne 1', 'Dupliquer')
  expect(await save()).toEqual(['Murs:Briques', 'Murs:Briques', 'Murs:Enduit', 'Toit:Tôles'])
})

it('dépose une ligne à la place d’une autre', async () => {
  const { names } = open()
  const handle = await screen.findByText('Ligne 2')
  const data = new Map<string, string>()
  const dataTransfer = {
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
  }
  fireEvent.dragStart(handle, { dataTransfer })
  const target = screen.getByText('Ligne 1').closest('li')
  if (!target) throw new Error('ligne absente')
  fireEvent.dragOver(target, { dataTransfer })
  fireEvent.drop(target, { dataTransfer })
  await waitFor(() => expect(names()).toEqual(['Enduit', 'Briques', 'Tôles']))
})

it('insère plusieurs prestations choisies dans le catalogue', async () => {
  const { user, save } = open()
  await user.click(await screen.findByRole('button', { name: 'Catalogue' }))
  const panel = within(screen.getByRole('region', { name: 'Catalogue' }))
  await user.type(await panel.findByLabelText('Rechercher une prestation'), 'zzz')
  expect(panel.getByText('Rien à ce nom. Ajoutez une ligne libre.')).toBeVisible()
  await user.clear(panel.getByLabelText('Rechercher une prestation'))
  await user.click(panel.getByRole('checkbox', { name: /Couverture en tôle/ }))
  await user.selectOptions(panel.getByLabelText('Catégorie du catalogue'), 'Finitions')
  expect(panel.queryByRole('checkbox', { name: /Couverture/ })).toBeNull()
  await user.click(panel.getByRole('checkbox', { name: /Peinture intérieure/ }))
  await user.click(panel.getByRole('checkbox', { name: /Peinture intérieure/ }))
  await user.click(panel.getByRole('checkbox', { name: /Peinture intérieure/ }))
  await user.click(panel.getByRole('button', { name: 'Insérer la sélection (2)' }))
  expect(screen.queryByRole('region', { name: 'Catalogue' })).toBeNull()
  // Les quantités restent à saisir : rien n'est inventé à la place de l'ingénieur.
  for (const input of screen.getAllByLabelText('Quantité'))
    if (!(input as HTMLInputElement).value) await user.type(input, '4')
  expect(await save()).toEqual([
    'Murs:Briques',
    'Murs:Enduit',
    'Murs:Couverture en tôle',
    'Murs:Peinture intérieure',
    'Toit:Tôles',
  ])
})

it('change une ligne de lot et replie un lot', async () => {
  const { user, save } = open()
  const first = (await screen.findByText('Ligne 1')).closest('li')
  if (!first) throw new Error('ligne absente')
  await user.click(within(first).getByRole('button', { name: 'Plus d’options' }))
  await user.selectOptions(within(first).getByLabelText('Lot'), 'Toit')
  const lot = screen.getByRole('button', { name: /^1\. Murs ?\(1\)$/ })
  await user.click(lot)
  expect(lot).toHaveAttribute('aria-expanded', 'false')
  await user.click(lot)
  expect(lot).toHaveAttribute('aria-expanded', 'true')
  expect(await save()).toEqual(['Murs:Enduit', 'Toit:Briques', 'Toit:Tôles'])
})

it('prépare le devis à l’envoi, puis revient au brouillon', async () => {
  let current = quote({ can_edit: true, review_state: 'brouillon' })
  const states: string[] = []
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
    http.get('/api/v1/services', () => HttpResponse.json(SERVICES)),
    http.post('/api/v1/quotes/q-1/review', async ({ request }) => {
      const { state } = (await request.json()) as { state: 'verification' | 'pret' | 'brouillon' }
      states.push(state)
      current = { ...current, review_state: state }
      return HttpResponse.json(current)
    }),
  ])
  await user.click(await screen.findByRole('button', { name: 'Actions du brouillon' }))
  await user.click(screen.getByRole('menuitem', { name: 'Commencer la vérification' }))
  await user.click(await screen.findByRole('button', { name: 'Marquer prêt à transmettre' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Marquer prêt à transmettre' })).toBeNull())
  await user.click(screen.getByRole('button', { name: 'Actions du brouillon' }))
  await user.click(screen.getByRole('menuitem', { name: 'Revenir au brouillon' }))
  await waitFor(() => expect(states).toEqual(['verification', 'pret', 'brouillon']))
})

it('retire une offre transmise après confirmation', async () => {
  let current = quote({ status: 'envoye', can_withdraw: true, sent_at: '2026-12-04T08:00:00Z' })
  let withdrawn = false
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(current)),
    http.post('/api/v1/quotes/q-1/withdraw', () => {
      withdrawn = true
      current = { ...current, status: 'retire', can_withdraw: false }
      return HttpResponse.json(current)
    }),
  ])
  await user.click(await screen.findByRole('button', { name: 'Retirer l’offre' }))
  expect(withdrawn).toBe(false)
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Retirer' }))
  expect(await screen.findByText('Offre retirée.')).toBeInTheDocument()
  expect(withdrawn).toBe(true)
})

it('propose un avenant avec sa variation et sa nouvelle échéance', async () => {
  let sent: unknown
  const accepted = quote({ status: 'accepte', can_amend: true })
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(accepted)),
    http.post('/api/v1/quotes/q-1/amendments', async ({ request }) => {
      sent = await request.json()
      return HttpResponse.json(accepted)
    }),
  ])
  await user.type(await screen.findByLabelText('Objet de l’avenant'), 'Terrasse couverte')
  await user.type(screen.getByLabelText('Variation du prix HT (Ar)'), '2500000')
  fireEvent.change(screen.getByLabelText('Nouvelle échéance (facultatif)'), {
    target: { value: '2027-09-30' },
  })
  fireEvent.submit(screen.getByLabelText('Objet de l’avenant'))
  await waitFor(() =>
    expect(sent).toEqual({
      description: 'Terrasse couverte',
      amount_ht: 2_500_000,
      proposed_end: '2027-09-30',
    }),
  )
})
