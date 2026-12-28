import { render, waitFor } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { expect, it } from 'vitest'

import { DocumentTitle } from './DocumentTitle'

it('nomme l’onglet d’après la page affichée', async () => {
  const router = createMemoryRouter([
    {
      element: (
        <>
          <DocumentTitle />
          <Outlet />
        </>
      ),
      children: [
        { path: '/', element: <h1>Combien coûtera votre maison ?</h1> },
        { path: '/devis', element: <h1>Devis</h1> },
        {
          path: '/projet',
          element: (
            <div data-page-title="Planning · Maison Rakoto">
              <h1>Maison Rakoto</h1>
            </div>
          ),
        },
      ],
    },
  ])
  render(<RouterProvider router={router} />)
  await waitFor(() => expect(document.title).toMatch(/^IOLTY — /))
  await router.navigate('/devis')
  await waitFor(() => expect(document.title).toBe('Devis · IOLTY'))
  await router.navigate('/projet')
  await waitFor(() => expect(document.title).toBe('Planning · Maison Rakoto · IOLTY'))
})
