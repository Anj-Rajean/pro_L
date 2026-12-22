import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clientUser, demand, project, quote, renderAs, simulation } from '@/test/business'

import { GlobalSearch } from '../search/GlobalSearch'
import { SpacePage } from './SpacePage'

vi.mock('../architecture/HouseScene', () => ({
  default: ({ design }: { design: { plan: { name: string } } }) => (
    <button>Recentrer {design.plan.name}</button>
  ),
}))

afterEach(() => {
  vi.unstubAllGlobals()
})

const api = (data: Record<string, unknown[]> = {}) => [
  ...['simulations', 'demands', 'quotes', 'projects'].map((name) =>
    http.get(`/api/v1/${name}`, () => HttpResponse.json(data[name] ?? [])),
  ),
  http.get('/api/v1/notifications', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, page_size: 5, unread: 0 }),
  ),
  http.get('/api/v1/projects/:id/photos', () => HttpResponse.json([])),
]

beforeEach(() => window.localStorage.clear())

describe('Tableau de bord du client', () => {
  it('accueille un nouveau client sans cartes à zéro', async () => {
    renderAs(clientUser(), '/espace', '/espace', <SpacePage />, api())
    expect(await screen.findByText('Votre future maison commence ici.')).toBeInTheDocument()
    expect(document.querySelector('.atelier-welcome [data-model="Fihavanana"] img')).toHaveAttribute(
      'src',
      '/maisons/Fihavanana.webp',
    )
    expect(screen.getByRole('link', { name: 'Commencer une simulation' })).toHaveAttribute(
      'href',
      '/simulation',
    )
    expect(screen.queryByRole('region', { name: 'Mes dossiers' })).not.toBeInTheDocument()
  })

  it('montre le projet le plus récent, puis celui que le client choisit', async () => {
    const recent = project({
      house_model: 'Sava',
      progress: 42,
      status: 'en_cours',
      last_activity_at: '2026-12-07T08:00:00Z',
    })
    const other = project({
      progress: 0,
      house_model: 'Nosy',
      id: 'p-2',
      reference: 'PRJ-00002',
      name: 'Maison à Itaosy',
      status: 'planifie',
    })
    const { user, unmount } = renderAs(clientUser(), '/espace', '/espace', <SpacePage />, [
      http.get('/api/v1/projects/:id', ({ params }) =>
        HttpResponse.json(params.id === 'p-2' ? other : recent),
      ),
      ...api({ projects: [other, recent], demands: [demand({ status: 'acceptee' })] }),
    ])
    expect(await screen.findByRole('heading', { name: 'Maison à Ivato' })).toBeInTheDocument()
    expect(document.querySelector('.atelier-cover[data-model="Sava"] use[data-progress]')).toHaveAttribute(
      'data-progress',
      '42',
    )
    await user.selectOptions(screen.getByLabelText('Projet affiché'), 'p-2')
    expect(screen.getByRole('heading', { name: 'Maison à Itaosy' })).toBeInTheDocument()
    expect(document.querySelector('.atelier-cover[data-model="Nosy"] use[data-progress]')).toHaveAttribute(
      'data-progress',
      '0',
    )
    unmount()
    expect(window.localStorage.getItem('iolty.projet-principal')).toBe('p-2')
  })

  it('affiche les modèles 3D du projet et de la simulation avec des commandes hors du lien', async () => {
    vi.stubGlobal('WebGL2RenderingContext', vi.fn())
    const main = project({ house_model: 'Imerina', status: 'en_cours', progress: 42 })
    renderAs(clientUser(), '/espace', '/espace', <SpacePage />, [
      http.get('/api/v1/projects/:id', () => HttpResponse.json(main)),
      ...api({ projects: [main], simulations: [simulation({ house_model: 'Sava' })] }),
    ])
    expect(await screen.findByRole('button', { name: 'Recentrer Imerina' })).toBeInTheDocument()
    expect((await screen.findByRole('button', { name: 'Recentrer Sava' })).closest('a')).toBeNull()
  })

  it('présente les décisions attendues et les compteurs réels', async () => {
    renderAs(
      clientUser(),
      '/espace',
      '/espace',
      <SpacePage />,
      api({
        simulations: [simulation({ demands: [{ id: 'dem-1', reference: 'DEM-00001' }] })],
        demands: [demand({ status: 'devis' })],
        quotes: [quote({ status: 'envoye' }), quote({ id: 'q-2', status: 'envoye', is_expired: true })],
      }),
    )
    const metrics = await screen.findByRole('region', { name: 'Mes dossiers' })
    expect(within(metrics).getByRole('link', { name: /Devis à examiner/ })).toHaveTextContent('1')
    expect(screen.getByRole('link', { name: 'Examiner le devis' })).toHaveAttribute('href', '/devis/q-1')
    const steps = screen.getByRole('list', { name: 'Parcours de Maison à Ivato' })
    expect(within(steps).getByText(/Devis/).closest('li')).toHaveAttribute('aria-current', 'step')
  })

  it('propose de réessayer après une erreur', async () => {
    renderAs(clientUser(), '/espace', '/espace', <SpacePage />, [
      http.get('/api/v1/demands', () =>
        HttpResponse.json({ error: { code: 'forbidden', message: 'Accès refusé.' } }, { status: 403 }),
      ),
      ...api(),
    ])
    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument()
    expect(screen.queryByText('Votre future maison commence ici.')).not.toBeInTheDocument()
  })
})

describe('Recherche globale', () => {
  it('s’ouvre au clavier et cherche sans tenir compte des accents', async () => {
    const { user } = renderAs(
      clientUser(),
      '/espace',
      '/espace',
      <GlobalSearch />,
      api({ projects: [project({ name: 'Résidence des Pins' })], demands: [demand()] }),
    )
    await screen.findByRole('button', { name: 'Rechercher dans l’application' })
    await user.keyboard('{Control>}k{/Control}')
    await user.type(await screen.findByRole('searchbox', { name: 'Rechercher' }), 'residence')
    expect(await screen.findByRole('link', { name: /Résidence des Pins/ })).toHaveAttribute(
      'href',
      '/projets/p-1',
    )
    expect(screen.queryByRole('link', { name: /DEM-00001/ })).not.toBeInTheDocument()
  })
})
