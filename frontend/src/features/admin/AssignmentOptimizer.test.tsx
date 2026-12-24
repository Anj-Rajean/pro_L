import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'

import { adminUser, renderAs } from '@/test/business'
import { AssignmentOptimizer } from './AssignmentOptimizer'

it('compare les charges et transmet seulement les recommandations confirmées', async () => {
  const path = '/api/v1/admin/matching/scenarios'
  const demand = { id: 'd', title: 'École', reference: 'D1', matching_mode: 'assisted' }
  const result = {
    proposals: [
      {
        id: 'd',
        title: 'École',
        candidate: { id: 'i', name: 'Aina', score: 90, load: 2, capacity: 3, experience: 6 },
        reason: 'Disponibilité',
      },
    ],
    selected: [],
    optimal: true,
  }
  const scenario = { id: 's', created_at: '2027-01-01T10:00:00Z', applied_at: null, result }
  let saved = false
  let applied = false
  const { user } = renderAs(
    adminUser(),
    '/admin',
    '/admin',
    <AssignmentOptimizer
      demands={[demand, { ...demand, id: 'direct', title: 'Villa', matching_mode: 'direct' }]}
    />,
    [
      http.get(path, () =>
        HttpResponse.json(
          saved
            ? [
                applied
                  ? { ...scenario, applied_at: scenario.created_at, result: { ...result, selected: ['d'] } }
                  : scenario,
              ]
            : [],
        ),
      ),
      http.post(path, async ({ request }) => {
        expect(await request.json()).toEqual({
          requests: { d: { qualification: '', specialization: 'Structure' } },
        })
        saved = true
        return HttpResponse.json(scenario, { status: 201 })
      }),
      http.post(path + '/s/apply', async ({ request }) => {
        expect(await request.json()).toEqual({ requests: ['d'] })
        applied = true
        return HttpResponse.json(scenario)
      }),
    ],
  )
  expect(screen.queryByText(/Villa/)).toBeNull()
  await user.click(await screen.findByRole('checkbox', { name: /École/ }))
  await user.type(screen.getByLabelText(/Spécialité requise/), 'Structure')
  await user.click(screen.getByRole('button', { name: 'Optimiser les affectations' }))
  expect(await screen.findByText(/Charge 2 → 3/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Valider la sélection' }))
  expect(applied).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Transmettre' }))
  expect(await screen.findByText(/Recommandations validées/)).toBeVisible()
})
