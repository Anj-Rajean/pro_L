import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { characteristicsFromParams } from '@/features/business/schemas'
import { SimulationPage } from '@/features/simulation/SimulationPage'
import { aiResult } from '@/test/ai'
import { clientUser, renderAs } from '@/test/business'
import { renderRoutes } from '@/test/render'
import { server } from '@/test/server'

import { DEMO_CRITICAL, DEMO_PROJECT, DEMO_TOTAL_DAYS } from './data/demo'
import { JOURNEY, QUOTE_LINES, QUOTE_TOTAL } from './data/journey'
import { LandingPage } from './LandingPage'

const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  server.use(
    http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
    http.post('/api/v1/ai/project', async ({ request }) => {
      calls.push(JSON.stringify(await request.json()))
      return HttpResponse.json(aiResult())
    }),
  )
})
const open = () =>
  renderRoutes(
    [
      { path: '/', element: <LandingPage /> },
      { path: '/simulation', element: <SimulationPage /> },
      { path: '*', element: <p>autre page</p> },
    ],
    '/',
  )
const section = async (name: string | RegExp) => within(await screen.findByRole('region', { name }))

describe('Accueil', () => {
  it('affiche toutes les sections dans l’ordre', async () => {
    open()
    await screen.findByRole('heading', { level: 1 })
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .filter((h) => h.id.endsWith('-titre'))
        .map((h) => h.textContent),
    ).toEqual([
      'Tout votre projet. Au même endroit.',
      'De votre première idée à votre nouvelle maison.',
      'Votre projet commence ici.',
      'L’intelligence au service de votre construction.',
      'Découvrez IOLTY en action.',
      'Votre chantier, même à distance.',
      'Une plateforme. Des expériences adaptées.',
      'Vos questions, nos réponses.',
      'Votre future maison commence aujourd’hui.',
    ])
  })

  it('présente les cinq maisons et relie chaque aperçu à son configurateur', async () => {
    const { user } = open()
    const link = await screen.findByRole('link', { name: 'Adapter cette maison' })
    for (const name of ['Imerina', 'Sava', 'Nosy', 'Compacte', 'Fihavanana', 'Imerina']) {
      expect(link).toHaveAttribute('href', '/simulation?modele=' + name)
      expect(document.querySelector('#accueil [data-model]')).toHaveAttribute('data-model', name)
      await user.click(screen.getByRole('button', { name: 'Maison suivante' }))
    }
  })
  it('les liens internes mènent à des sections existantes', async () => {
    const { container } = open()
    await screen.findByRole('heading', { level: 1 })
    const anchors = [...container.querySelectorAll('a[href^="/#"]')].map((a) => a.getAttribute('href') ?? '')
    expect(anchors.length).toBeGreaterThan(5)
    for (const href of anchors) expect(container.querySelector(href.slice(1)), href).not.toBeNull()
  })

  it('parcours : chaque étape a son texte et son aperçu', async () => {
    const { user } = open()
    const journey = await section(/De votre première idée/)
    const preview = journey.getByTestId('apercu-etape')
    const seen = new Set<string>()
    for (const [i, step] of JOURNEY.entries()) {
      const button = journey.getByRole('button', { name: `Étape 0${i + 1} : ${step.name}` })
      await user.click(button)
      expect(button).toHaveAttribute('aria-current', 'step')
      expect(preview.querySelector('svg')).toHaveAttribute('data-stage', String(step.house))
      seen.add(preview.textContent)
    }
    expect(seen.size).toBe(8)
  })

  it('simulation : bloque les valeurs hors modèle puis transmet les chambres au seuil exact', async () => {
    const { user, router } = open()
    const form = within(await screen.findByRole('form', { name: 'Commencer une simulation' }))
    const surface = form.getByLabelText(/Surface/)
    const levels = form.getByLabelText(/Nombre de niveaux/)
    const bedrooms = form.getByLabelText(/Chambres/)
    const submit = form.getByRole('button', { name: 'Simuler mon projet' })
    for (const [field, value] of [
      [surface, '19'],
      [bedrooms, '21'],
    ] as const) {
      await user.clear(field)
      await user.type(field, value)
    }
    await user.click(submit)
    expect(surface).toHaveFocus()
    expect(surface).toHaveAccessibleDescription(/40 à 500/)
    expect(
      within(levels)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['RDC', 'R+1', 'R+2', 'R+3'])
    await user.selectOptions(levels, '4')
    expect(bedrooms).toHaveAccessibleDescription(/1 à 20/)
    for (const [field, value] of [
      [surface, '50.75'],
      [bedrooms, '20'],
    ] as const) {
      await user.clear(field)
      await user.type(field, value)
    }
    await user.click(submit)
    expect(surface).toHaveAccessibleDescription(/204 m²/)
    expect(router.state.location.pathname).toBe('/')
    expect(calls).toHaveLength(0)
    await user.clear(surface)
    await user.type(surface, '51')
    await user.click(submit)
    await screen.findByRole('region', { name: 'Résultat de l’estimation' })
    expect(JSON.parse(calls[0] ?? '')).toMatchObject({
      surface_habitable_m2: 204,
      nb_niveaux: 4,
      nb_chambres: 20,
      nb_sdb_wc: 3,
    })
  })

  it('simulation : adapte la maison puis transmet les valeurs au vrai formulaire', async () => {
    const { user, router, container } = open()
    const form = within(await screen.findByRole('form', { name: 'Commencer une simulation' }))
    await user.selectOptions(form.getByLabelText(/Nombre de niveaux/), '3')
    const surface = form.getByLabelText(/Surface habitable/)
    await user.clear(surface)
    await user.type(surface, '100')
    expect(form.getByText(/100 × 3 = 300 m²/)).toBeInTheDocument()
    expect(container.querySelector('#simulation svg[data-floors]')).toHaveAttribute('data-floors', '3')
    expect(calls).toHaveLength(0)
    await user.selectOptions(form.getByLabelText('Finition'), 'haut_standing')
    await user.click(form.getByRole('button', { name: 'Simuler mon projet' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/simulation'))
    expect(await screen.findByRole('region', { name: 'Résultat de l’estimation' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Configuration' }))
    expect(screen.getByRole('button', { name: 'R+2' })).toHaveAttribute('aria-pressed', 'true')
    expect(calls).toHaveLength(1)
    expect(JSON.parse(calls[0] ?? '')).toMatchObject({
      surface_habitable_m2: 300,
      nb_niveaux: 3,
      standing: 'haut_standing',
      nb_chambres: 9,
      region: 'Analamanga',
    })
  })

  it('valeurs invalides dans l’adresse : ignorées', () => {
    expect(characteristicsFromParams(new URLSearchParams())).toBeNull()
    expect(characteristicsFromParams(new URLSearchParams('surface=5'))).toBeNull()
    expect(characteristicsFromParams(new URLSearchParams('surface=80&roof_type=or'))).toBeNull()
    expect(characteristicsFromParams(new URLSearchParams('surface=80'))).toMatchObject({
      surface: 80,
      levels: 1,
    })
  })

  it('intelligence artificielle : état réel des modèles et mention obligatoire', async () => {
    open()
    const ai = await section(/L’intelligence au service/)
    expect(ai.getAllByText('Disponible')).toHaveLength(2)
    expect(ai.getAllByText('Calcul par référentiel')).toHaveLength(3)
    expect(ai.getAllByText('En préparation')).toHaveLength(1)
    expect(ai.getByText(/ne remplacent pas l’expertise/)).toBeInTheDocument()
  })

  it('planning : cinq vues des mêmes tâches, au clic et au clavier', async () => {
    const { user } = open()
    const planning = await section(/IOLTY en action/)
    expect(await planning.findByRole('list', { name: 'Diagramme de Gantt' })).toBeInTheDocument()
    await user.click(planning.getByRole('tab', { name: 'Tableau' }))
    expect(planning.getByRole('table')).toHaveTextContent('Murs de l’étage')
    await user.keyboard('{ArrowRight}')
    expect(planning.getByRole('tab', { name: 'Calendrier' })).toHaveFocus()
    expect(planning.getByText(/juillet 2027/i)).toBeInTheDocument()
    await user.click(planning.getByRole('tab', { name: 'Kanban' }))
    expect(planning.getByRole('region', { name: /^En cours/ })).toHaveTextContent('Murs de l’étage')
    await user.keyboard('{End}')
    await user.click(planning.getByRole('button', { name: /^Couverture, durée/ }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Charpente')
  })

  it('suivi et profils : le contenu suit la sélection', async () => {
    const { user, container } = open()
    const tracking = await section(/Votre chantier/)
    await user.click(tracking.getByRole('tab', { name: '100 %' }))
    expect(tracking.getByRole('tabpanel')).toHaveTextContent('Maison terminée')
    expect(container.querySelector('#suivi svg[data-stage]')).toHaveAttribute('data-stage', '5')

    const spaces = await section(/Une plateforme/)
    expect(spaces.getByRole('link', { name: 'Créer mon compte' })).toHaveAttribute('href', '/inscription')
    await user.click(spaces.getByRole('tab', { name: 'Ingénieur' }))
    expect(spaces.getByText(/sur invitation/)).toBeInTheDocument()
    expect(spaces.queryByRole('link', { name: 'Créer mon compte' })).not.toBeInTheDocument()
    await user.click(spaces.getByRole('tab', { name: 'Administrateur' }))
    expect(spaces.queryByRole('link')).not.toBeInTheDocument()
  })

  it('démonstration : filtres, pages et réinitialisation, sans appel au serveur', async () => {
    const { user } = open()
    const demo = await section(/IOLTY en action/)
    await user.click(await demo.findByRole('tab', { name: 'Planning' }))
    await user.type(demo.getByRole('searchbox'), 'peinture')
    expect(demo.getByRole('button', { name: /^Peinture/ })).toBeInTheDocument()
    expect(demo.queryByRole('button', { name: /^Fouilles/ })).not.toBeInTheDocument()
    await user.type(demo.getByRole('searchbox'), 'zzz')
    expect(demo.getByText('Aucune tâche ne correspond aux filtres.')).toBeInTheDocument()
    await user.click(demo.getByRole('tab', { name: 'Matériaux' }))
    expect(demo.getByRole('row', { name: /Gravillons/ })).toHaveTextContent('Dépassement')
    await user.click(demo.getByRole('button', { name: 'Réinitialiser la démonstration' }))
    expect(demo.getByRole('tab', { name: 'Planning' })).toHaveAttribute('aria-selected', 'true')
    expect(demo.getByRole('searchbox')).toHaveValue('')
    expect(calls).toHaveLength(0)
  })

  it('questions fréquentes et menu mobile', async () => {
    const { user, router } = open()
    const faq = await section(/Vos questions/)
    const question = faq.getByText(/Puis-je effectuer une simulation/)
    await user.click(question)
    expect(question.closest('details')).toHaveAttribute('open')
    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }))
    const links = screen.getAllByRole('link', { name: 'Simulation' })
    await user.click(links.find((l) => l.closest('#menu-public')) ?? document.body)
    await waitFor(() => expect(router.state.location.pathname).toBe('/simulation'))
  })

  it('personne connectée : aucun bouton d’inscription', async () => {
    renderAs(clientUser(), '/', '/', <LandingPage />)
    const banner = within(await screen.findByRole('banner'))
    expect(await banner.findByRole('link', { name: 'Mon espace' })).toHaveAttribute('href', '/espace')
    for (const name of ['Créer un compte', 'Créer mon compte', 'Commencer'])
      expect(screen.queryByRole('link', { name })).not.toBeInTheDocument()
  })
})

describe('Données de démonstration', () => {
  it('chemin critique cohérent et dates en jours ouvrés', () => {
    expect(DEMO_TOTAL_DAYS).toBe(81)
    expect(DEMO_CRITICAL.filter((t) => !t.critical).map((t) => [t.id, t.total_float])).toEqual([
      ['plomberie', 1],
      ['menuiseries', 10],
      ['carrelage', 1],
    ])
    for (const { start_date, end_date } of DEMO_CRITICAL)
      for (const date of [start_date, end_date])
        expect([0, 6]).not.toContain(new Date(`${date}T00:00:00Z`).getUTCDay())
    expect(DEMO_PROJECT.can_manage).toBe(false)
  })
  it('total du devis', () => {
    expect(QUOTE_TOTAL).toBe(QUOTE_LINES.reduce((sum, l) => sum + l.quantity * l.price, 0))
    expect(QUOTE_TOTAL).toBe(90_000_000)
  })
})
