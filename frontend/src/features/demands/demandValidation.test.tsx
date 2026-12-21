import { screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { ApiError } from '@/lib/api'
import { clientUser, renderAs } from '@/test/business'

import { CHARACTERISTICS_DEFAULTS } from '../business/schemas'
import { DemandForm } from './DemandForm'
import { demandSchema } from './demandSchema'

const defaults = {
  ...CHARACTERISTICS_DEFAULTS,
  title: 'Maison familiale',
  description: 'Une maison familiale sur un terrain plat.',
  address: 'Lot 12',
  city: 'Antsirabe',
  land_area: 50,
  levels: 2,
  desired_start: '2100-12-31',
  budget: 100,
}

it.each([
  { title: 'Mai​son' },
  { description: '‍'.repeat(25) },
  { address: '﻿Lot 12' },
  { city: 'Ville‮' },
  { desired_start: '2101-01-01' },
  { desired_start: '2100-02-29' },
  { surface: 100.01 },
  { rooms: 26 },
  { land_area: 1_000_000.01 },
  { budget: 10_000_000_000_000 },
  { budget: 0.001 },
  { budget: 12.345 },
  { land_area: 50.111 },
  { surface: 99.111 },
])('refuse %o', (change) => {
  expect(demandSchema.safeParse({ ...defaults, ...change }).success).toBe(false)
})

it('accepte les bornes incluses, les centimes et le terrain inconnu', () => {
  for (const change of [
    { rooms: 25, budget: 0.01 },
    { land_area: 1_000_000, budget: 9_999_999_999_999.99 },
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
  expect(await screen.findByText(/1 Ar\/m²/)).toBeVisible()
  const next = () => user.click(screen.getByRole('button', { name: 'Continuer' }))
  await next()
  await user.click(screen.getByRole('button', { name: /recevoir des candidatures/ }))
  await next()
  await next()
  await user.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(screen.getByLabelText('Ville')).toHaveFocus())
  expect(screen.getByText('Ville inconnue.')).toBeVisible()
})
