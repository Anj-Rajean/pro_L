import { screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'

import type { Prediction } from '@/features/business/types'
import { engineerUser, project, renderAs } from '@/test/business'

import { PredictionsSection } from './PredictionsSection'

const proposal = (duration_months: number, total_days: number): Prediction => ({
  id: 'pred-1',
  method: 'ml',
  model_version: 1,
  cost: 99_000_000,
  duration_months,
  resources: { total_days, workers: 6, stages: [], materials: [] },
  status: 'proposee',
  review_note: null,
  reviewed_at: null,
  created_at: '2026-12-05T08:00:00Z',
})
const open = (prediction: Prediction) =>
  renderAs(
    engineerUser(),
    '/test',
    '/test',
    <PredictionsSection project={project({ can_manage: true, predictions: [prediction] })} />,
  )

it('explique pourquoi le planning proposé est plus long que la durée estimée', async () => {
  const { user } = open(proposal(4.8, 200))
  await user.click(await screen.findByRole('button', { name: 'Examiner' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('4,8 mois')).toBeVisible()
  expect(dialog.getByText(/Le planning proposé dure 200 jours calendaires/)).toBeVisible()
})

it('ne dit rien de plus quand les deux durées concordent', async () => {
  const { user } = open(proposal(4.5, 135))
  await user.click(await screen.findByRole('button', { name: 'Examiner' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('4,5 mois')).toBeVisible()
  expect(dialog.queryByText(/Le planning proposé dure/)).toBeNull()
})
