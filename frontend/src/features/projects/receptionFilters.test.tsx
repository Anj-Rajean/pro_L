import { screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { engineerUser, project, renderAs } from '@/test/business'
import { ReceptionPage } from './ReceptionPage'

vi.mock('./useProjectContext', () => ({
  useProjectContext: () =>
    project({
      status: 'termine',
      handover: {
        manage: true,
        owner: false,
        version: 1,
        revision: 1,
        history: [],
        reserves: [],
        prepared_at: '2026-01-02T12:30:00Z',
        appointment: { at: '2026-01-06T12:30:00Z', status: 'confirmed', place: 'Chantier', minutes: 60 },
      },
    }),
}))

it('sépare les clés et leur justification et réinitialise la remise', async () => {
  const { user } = renderAs(engineerUser(), '/test', '/test', <ReceptionPage />)
  const open = await screen.findByText('Enregistrer la remise effective')
  await user.click(open)
  const keys = screen.getByLabelText('Nombre de clés remises')
  await user.type(keys, '0')
  expect(keys).toBeInvalid()
  await user.click(screen.getByLabelText(/Aucune clé physique/))
  const reason = screen.getByLabelText('Justification de l’absence de clés')
  expect(reason).toHaveValue('')
  await user.type(reason, '0...')
  expect(reason).toBeInvalid()
  await user.clear(reason)
  await user.type(reason, 'Accès par code')
  expect(reason).toBeValid()
  await user.click(screen.getByText('Annuler'))
  await user.click(open)
  expect(screen.getByLabelText('Nombre de clés remises')).toHaveValue(null)
})

it('refuse une réserve invisible', async () => {
  const { user } = renderAs(engineerUser(), '/test', '/test', <ReceptionPage />)
  await user.click(await screen.findByText('Ajouter une réserve'))
  const note = screen.getByLabelText('Description, preuve ou justification')
  await user.type(note, '​')
  expect(note).toBeInvalid()
  await user.clear(note)
  await user.type(note, 'Mur fissuré')
  expect(note).toBeValid()
})
