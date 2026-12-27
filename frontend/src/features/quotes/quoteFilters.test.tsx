import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { engineerUser, quote, renderAs } from '@/test/business'
import { QuoteDetailPage } from './QuoteDetailPage'

it('rouvre les coordonnées repliées et cible la première erreur du devis', async () => {
  const draft = quote({
    can_edit: true,
    details: {
      client_name: 'Rabe',
      client_email: '',
      client_phone: '',
      client_address: '',
      engineer_name: 'Rakoto',
      engineer_phone: '',
      engineer_email: '',
      site_address: 'Lot 3',
      site_city: 'Tana',
      site_region: '',
      description: '',
    },
  })
  const { user } = renderAs(engineerUser(), '/devis/q-1', '/devis/:id', <QuoteDetailPage />, [
    http.get('/api/v1/quotes/q-1', () => HttpResponse.json(draft)),
    http.get('/api/v1/services', () => HttpResponse.json([])),
    http.put('/api/v1/quotes/q-1', () => HttpResponse.json(draft)),
  ])
  const toggle = await screen.findByRole('button', { name: 'Informations' })
  await user.click(toggle)
  await user.type(screen.getByLabelText('Téléphone du client'), '12')
  await user.type(screen.getByLabelText('Téléphone de l’ingénieur'), '34')
  await user.type(screen.getByLabelText('Région du chantier'), 'Paris')
  await user.click(toggle)
  await user.click(screen.getByRole('button', { name: 'Conditions' }))
  await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'))
  expect(screen.getAllByText('Numéro de téléphone invalide.')).toHaveLength(2)
  expect(screen.getByText('Région inconnue.')).toBeVisible()
  await waitFor(() => expect(screen.getByLabelText('Téléphone du client')).toHaveFocus())
})
