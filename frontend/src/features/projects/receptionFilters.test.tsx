import { screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { engineerUser, project, renderAs } from '@/test/business'
import { ReceptionHistory } from './ReceptionHistory'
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
  const open = await screen.findByText('Enregistrer la remise')
  await user.click(open)
  const keys = screen.getByLabelText('Nombre de clés')
  await user.type(keys, '0')
  expect(keys).toBeInvalid()
  await user.click(screen.getByLabelText(/Pas de clés/))
  const reason = screen.getByLabelText('Pourquoi il n’y a pas de clés')
  expect(reason).toHaveValue('')
  await user.type(reason, '0...')
  expect(reason).toBeInvalid()
  await user.clear(reason)
  await user.type(reason, 'Accès par code')
  expect(reason).toBeValid()
  await user.click(screen.getByRole('button', { name: 'Annuler' }))
  await user.click(open)
  expect(screen.getByLabelText('Nombre de clés')).toHaveValue(null)
})

it('refuse une réserve invisible', async () => {
  const { user } = renderAs(engineerUser(), '/test', '/test', <ReceptionPage />)
  await user.click(await screen.findByText('Ajouter une réserve'))
  const note = screen.getByLabelText('Ce qu’il faut corriger')
  await user.type(note, '​')
  expect(note).toBeInvalid()
  await user.clear(note)
  await user.type(note, 'Mur fissuré')
  expect(note).toBeValid()
})

it('montre dans l’historique ce qui a changé, sans champ technique', async () => {
  const event = (revision: number, label: string, changes: object[]) => ({
    revision,
    version: 1,
    label,
    actor: 'Ingénieur',
    at: '2026-01-02T12:30:00Z',
    details: { changes },
  })
  const { user } = renderAs(
    engineerUser(),
    '/test',
    '/test',
    <ReceptionHistory
      onDownload={vi.fn()}
      state={{
        manage: true,
        owner: false,
        version: 1,
        revision: 2,
        reserves: [],
        history: [
          event(2, 'Rendez-vous confirmé', [
            { field: 'appointment.confirmed_at', before: null, after: '2026-01-02T12:30:00Z' },
            { field: 'appointment.status', before: 'proposed', after: 'confirmed' },
          ]),
          event(1, 'Rendez-vous proposé', [{ field: 'appointment.place', before: null, after: 'Chantier' }]),
        ],
      }}
    />,
  )
  await user.click(await screen.findByRole('button', { name: 'Historique' }))
  expect(screen.getByText('Proposé').tagName).toBe('S')
  expect(screen.getByText(/Lieu : Chantier/)).toBeInTheDocument()
  expect(screen.queryByText(/confirmed_at|Non renseignée/)).not.toBeInTheDocument()
})
