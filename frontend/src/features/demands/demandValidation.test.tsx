import { screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { ApiError } from '@/lib/api'
import { clientUser, renderAs, simulation } from '@/test/business'

import { CHARACTERISTICS_DEFAULTS } from '../business/schemas'
import { DemandForm } from './DemandForm'
import { demandDate, lastStartMonth, simulationStart, startLimitError } from './demandMonth'
import { demandSchema, minimumLandArea, demandSchemaFor } from './demandSchema'

const defaults = {
  ...CHARACTERISTICS_DEFAULTS,
  title: 'Maison familiale',
  description: 'Une maison familiale sur un terrain plat.',
  address: 'Lot 12',
  city: 'Antsirabe',
  land_area: 50,
  levels: 2,
  desired_start: lastStartMonth() + '-01',
  budget: 150_000_000,
}

it.each([
  { levels: 1.5 },
  { desired_start: '2001-01-01' },
  { title: 'Mai​son' },
  { description: '‍'.repeat(25) },
  { address: '﻿Lot 12' },
  { city: 'Ville‮' },
  { desired_start: '2101-01-01' },
  { desired_start: '2100-02-29' },
  { surface: 100.01 },
  { rooms: 26 },
  { rooms: 11 },
  { rooms: 2 },
  { land_area: 1_000_000.01 },
  { land_area: 5000.01 },
  { budget: 10_000_000_000_000 },
  { budget: 0.001 },
  { budget: 4_999_999.99 },
  { budget: 10_000_000_000.01 },
  { budget: 150_000_000.001 },
  { budget: 12.345 },
  { land_area: 50.111 },
  { surface: 99.111 },
])('refuse %o', (change) => {
  expect(demandSchema.safeParse({ ...defaults, ...change }).success).toBe(false)
})

it('accepte les bornes incluses, les centimes et le terrain inconnu', () => {
  for (const change of [
    { rooms: 10, budget: 5_000_000 },
    { land_area: 5000, budget: 10_000_000_000 },
    { land_area: 33.33, levels: 3, surface: 99.99 },
    { land_area: Number.NaN, desired_start: '', budget: Number.NaN },
  ])
    expect(demandSchema.safeParse({ ...defaults, ...change }).success).toBe(true)
})

it('place le focus sur la première erreur avant de continuer', async () => {
  const { user } = renderAs(
    clientUser(),
    '/',
    '/',
    <DemandForm
      progressive
      defaults={{ ...defaults, title: '', city: '' }}
      submitLabel="Envoyer"
      onSubmit={vi.fn()}
    />,
  )
  await user.click(await screen.findByRole('button', { name: 'Continuer' }))
  await waitFor(() => expect(screen.getByLabelText('Titre')).toHaveFocus())
})

it('affiche le prix au m² sans bloquer puis revient sur le premier champ refusé par l’API', async () => {
  const submit = vi.fn().mockRejectedValue(
    new ApiError(422, 'validation_error', 'Invalide', [
      { field: 'surface', message: 'Surface invalide.' },
      { field: 'city', message: 'Ville inconnue.' },
    ]),
  )
  const { user } = renderAs(
    clientUser(),
    '/',
    '/',
    <DemandForm progressive defaults={defaults} submitLabel="Envoyer" onSubmit={submit} />,
  )
  expect(await screen.findByText(/1\s500\s000 Ar\/m²/)).toBeVisible()
  const next = () => user.click(screen.getByRole('button', { name: 'Continuer' }))
  await next()
  await user.click(screen.getByRole('button', { name: /recevoir des candidatures/ }))
  expect(screen.getByRole('heading', { name: 'Étapes suivantes' })).toBeVisible()
  await next()
  await user.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(screen.getByLabelText('Ville')).toHaveFocus())
  expect(screen.getByText('Ville inconnue.')).toBeVisible()
})

it('convertit le mois souhaité en date recevable et ignore les mois périmés', () => {
  expect(demandDate('2031-04', '2031-04-12')).toBe('2031-04-12')
  expect(demandDate('2031-05', '2031-04-12')).toBe('2031-05-01')
  expect(demandDate('2031-03', '2031-04-12')).toBe('')
  expect(simulationStart({ annee: 2001, mois_demarrage: 2 })).toBe('')
})

it('arrondit le terrain au centime supérieur et préserve les anciens dossiers', () => {
  expect(minimumLandArea(100, 3)).toBe(33.34)
  expect(minimumLandArea(15, 1)).toBe(20)
  expect(demandSchemaFor(1_000_000).safeParse({ ...defaults, land_area: 1_000_000 }).success).toBe(true)
  expect(demandSchemaFor(6000).safeParse({ ...defaults, land_area: 6001 }).success).toBe(false)
})

it('limite le démarrage au même mois trois ans plus tard, y compris en février', () => {
  expect(lastStartMonth('2028-02-29')).toBe('2031-02')
  expect(startLimitError('2031-02-28', '2028-02-29')).toBeUndefined()
  expect(startLimitError('2031-03-01', '2028-02-29')).toContain('février 2031')
})

it('propose l’année en cours et les trois suivantes et signale un ancien choix hors limite', async () => {
  const { user } = renderAs(
    clientUser(),
    '/',
    '/',
    <DemandForm
      progressive
      defaults={{ ...defaults, desired_start: '2100-12-31' }}
      submitLabel="Envoyer"
      onSubmit={vi.fn()}
    />,
  )
  const year = await screen.findByLabelText('Année de démarrage')
  const limitYear = Number(lastStartMonth().slice(0, 4))
  expect(Array.from(year.querySelectorAll('option'), (option) => option.value)).toEqual([
    '',
    ...[-3, -2, -1, 0].map((i) => String(limitYear + i)),
  ])
  expect(screen.getByText(/dépasse la limite de 3 ans/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Continuer' }))
  await waitFor(() => expect(year).toHaveFocus())
  await user.selectOptions(year, String(limitYear - 1))
  await waitFor(() => expect(screen.queryByText(/dépasse la limite de 3 ans/)).toBeNull())
  await user.click(screen.getByRole('button', { name: 'Continuer' }))
  expect(await screen.findByRole('heading', { name: 'Étapes suivantes' })).toBeVisible()
})

it('explique les bornes du budget et accepte une correction ou un champ vide', async () => {
  const { user } = renderAs(
    clientUser(),
    '/',
    '/',
    <DemandForm
      progressive
      defaults={{ ...defaults, budget: Number.NaN }}
      submitLabel="Envoyer"
      onSubmit={vi.fn()}
    />,
  )
  const budget = await screen.findByLabelText('Budget envisagé (Ar)')
  expect(budget).toHaveValue(null)
  await user.type(budget, '4999999')
  await user.tab()
  expect(await screen.findByText('Le budget minimum est de 5 000 000 Ar.')).toBeVisible()
  await user.clear(budget)
  await user.type(budget, '10000000001')
  await user.tab()
  expect(await screen.findByText('Le budget maximum est de 10 000 000 000 Ar.')).toBeVisible()
  await user.clear(budget)
  await user.type(budget, '150000000')
  await waitFor(() => expect(budget).not.toHaveAttribute('aria-invalid', 'true'))
  await user.clear(budget)
  await user.click(screen.getByRole('button', { name: 'Continuer' }))
  expect(await screen.findByRole('heading', { name: 'Étapes suivantes' })).toBeVisible()
})

it('tient compte des salles d’eau enregistrées pour calculer la surface minimale', () => {
  const schema = demandSchemaFor(
    5000,
    simulation({ levels: 2, ai_parameters: { details: { nb_sdb_wc: 4 } } }),
  )
  expect(schema.safeParse({ ...defaults, rooms: 8, surface: 80.99 }).success).toBe(false)
  expect(schema.safeParse({ ...defaults, rooms: 8, surface: 81 }).success).toBe(true)
})
