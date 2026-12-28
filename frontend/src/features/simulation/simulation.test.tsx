import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { aiCatalog, aiResult } from '@/test/ai'
import { clientUser, engineerUser, renderAs, simulation } from '@/test/business'
import { authenticated, renderPage, renderRoutes, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'
import type { SessionUser } from '@/lib/types'

import { classicInitial, classicSimulationInput } from './classic'
import { CompareSimulationsPage } from './CompareSimulationsPage'
import { MySimulationsPage } from './MySimulationsPage'
import { SimulationLayout } from './SimulationLayout'
import { SimulationDetailPage } from './SimulationDetailPage'
import { SimulationPage } from './SimulationPage'
import { firstStartMonth, startMonths } from '../ai/startMonths'

describe('Simulation publique', () => {
  it('classe les mois jusqu’à 24 mois puis comme indicatifs jusqu’à 36 mois', () => {
    const months = startMonths(new Date('2026-12-21T12:00:00Z'))
    expect(months.find((month) => month.offset === 0)).toMatchObject({
      year: 2026,
      month: 12,
      available: true,
      indicative: false,
    })
    expect(months.find((month) => month.offset === 24)).toMatchObject({
      year: 2028,
      month: 12,
      available: true,
      indicative: false,
    })
    expect(months.find((month) => month.offset === 25)).toMatchObject({
      year: 2029,
      month: 1,
      available: true,
      indicative: true,
    })
    expect(months.find((month) => month.offset === 36)).toMatchObject({
      year: 2029,
      month: 12,
      available: true,
      indicative: true,
    })
    expect(months.find((month) => month.offset === -1)?.available).toBe(false)
  })

  it('grise les mois hors fenêtre et transmet le mois sélectionné', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await screen.findByRole('button', { name: 'Simuler mon projet' })
    const options = startMonths()
    const allowed = options.filter((option) => option.available)
    const unavailable = options.filter((option) => !option.available)
    expect(allowed).toHaveLength(37)
    expect(unavailable.length).toBeGreaterThan(0)
    const later = options.find((option) => option.offset === 25)
    if (!later) throw new Error('Le mois indicatif est absent.')
    const year = screen.getByLabelText('Année de démarrage')
    expect(within(year).getAllByRole('option')).toHaveLength(4)
    await user.selectOptions(year, String(later.year))
    const months = within(screen.getByRole('group', { name: 'Mois de démarrage' }))
    const monthLabel = later.label.split(' ')[0]
    if (!monthLabel) throw new Error('Libellé du mois absent.')
    await user.click(months.getByRole('button', { name: monthLabel }))
    expect(months.getByRole('button', { name: monthLabel })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('status')).toHaveTextContent(/le résultat est moins sûr/)
    expect(screen.queryByText('Paramètres complémentaires')).toBeNull()
    expect(screen.queryByText('Hauteur sous plafond')).toBeNull()
    expect(screen.queryByText('Zone cyclonique')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByRole('region', { name: 'Résultat de l’estimation' })).toBeInTheDocument()
    expect(body).toMatchObject({ annee: later.year, mois_demarrage: later.month })
  })

  it('met à jour le résumé, les contrôles et les onglets avec les vrais résultats', async () => {
    const result = aiResult()
    result.quantities.push({ code: 'total_peinture_litres', label: 'Peinture', quantity: 50, unit: 'litres' })
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', ({ request }) => {
        expect(new URL(request.url).search).toBe('')
        return HttpResponse.json(result)
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    expect(await screen.findByText(/= 125 m²|· 125 m²/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'R+3' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByRole('slider', { name: 'Ajuster surface habitable par niveau' }), {
      target: { value: '45' },
    })
    expect(screen.getByText(/= 180 m²/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'R+2' }))
    expect(screen.getByRole('button', { name: 'R+2' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('radio', { name: 'Standard' }))
    expect(screen.getByRole('radio', { name: 'Standard' })).toBeChecked()
    expect(
      screen.queryByText(/route carrossable|Mur de soutènement|Installation solaire|Autonomie en eau|V03/i),
    ).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByRole('tab', { name: 'Estimation', selected: true })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Planning' }))
    expect(screen.getByRole('table', { name: 'Planning par étape' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Ressources' }))
    const materials = screen.getByRole('table', { name: 'Matériaux principaux' })
    expect(materials).toHaveTextContent('668 sacs de 50 kg')
    expect(materials).toHaveTextContent('Fer à béton')
    expect(materials).not.toHaveTextContent('Peinture')
    expect(screen.queryByText(/Bon de commande|Matériaux par étape|Main-d’œuvre/)).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Configuration' }))
    expect(screen.getByLabelText(/Surface habitable/)).toHaveValue(45)
  })

  it('propose les matériaux du modèle et écarte les prix régionaux de briques pour un mur en parpaings', async () => {
    const result = aiResult()
    result.quantities = [{ code: 'total_parpaings_pcs', label: 'Parpaings', unit: 'pièces', quantity: 800 }]
    result.relational?.materials.push({
      code: 'MAT_BRI',
      name: 'Briques régionales',
      unit: 'pièces',
      quantity: 4000,
      stage_code: 'E06',
      stage_label: 'Murs',
      unit_price_mga: 110,
      cost_mga: 440000,
    })
    let material = ''
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', async ({ request }) => {
        material = ((await request.json()) as { materiau_mur_principal: string }).materiau_mur_principal
        return HttpResponse.json(result)
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const select = await screen.findByLabelText(/Matériau des murs/)
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Brique cuite', 'Parpaing creux'])
    await user.selectOptions(select, 'parpaing_creux')
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    const summary = await screen.findByRole('region', { name: 'Résultat de l’estimation' })
    expect(material).toBe('parpaing_creux')
    expect(summary).toHaveTextContent('800 pièces')
    expect(summary).not.toHaveTextContent('Briques régionales')
    expect(summary).toHaveTextContent('Ciment 50 kg')
  })

  it('affiche l’estimation sans compte et sans jeton', async () => {
    let body: Record<string, unknown> = {}
    let authorization: string | null = 'non lu'
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        authorization = request.headers.get('Authorization')
        return HttpResponse.json(aiResult({ warnings: ['Vérifiez la surface.'] }))
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const surface = await screen.findByLabelText(/Surface habitable/)
    await user.clear(surface)
    await user.type(surface, '120')
    fireEvent.change(screen.getByLabelText(/^Chambres/), { target: { value: '2' } })
    expect(screen.getByText('2 chambres × 4 niveaux = 8 chambres')).toBeInTheDocument()
    expect(screen.getByLabelText('Région du chantier')).toHaveValue('Analamanga')
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByText('245 700 000 Ar', { exact: false })).toBeInTheDocument()
    expect(body).toMatchObject({
      surface_habitable_m2: 480,
      nb_chambres: 8,
      nb_sdb_wc: 4,
      nb_niveaux: 4,
      region: 'Analamanga',
      materiau_mur_principal: 'brique_cuite',
    })
    expect(Object.keys(body)).toHaveLength(20)
    expect(authorization).toBeNull()
    expect(screen.getByText('Vérifiez la surface.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Créez un compte' })).toBeInTheDocument()
  })

  it('ne tronque pas les anciens liens et bloque une surface incohérente', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/ai/project', () => {
        calls++
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderRoutes(
      [{ path: '/simulation', element: <SimulationPage /> }],
      '/simulation?surface=40&rooms=25',
    )
    const bedrooms = await screen.findByLabelText(/Chambres/)
    expect(bedrooms).toHaveValue(25)
    await waitFor(() => expect(bedrooms).toHaveFocus())
    await user.clear(bedrooms)
    await user.type(bedrooms, '10')
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    const surface = screen.getByLabelText(/Surface habitable/)
    expect(surface).toHaveAccessibleDescription(/114 m²/)
    expect(surface).toHaveFocus()
    expect(calls).toBe(0)
  })

  it('recalcule les totaux selon les niveaux et signale les terrains en pente', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/ai/project', () => {
        calls++
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const bedrooms = await screen.findByLabelText(/^Chambres/)
    const bathrooms = screen.getByLabelText(/^Salles d’eau et WC/)
    await user.click(screen.getByRole('button', { name: 'RDC' }))
    for (const field of [bedrooms, bathrooms]) fireEvent.change(field, { target: { value: '1' } })
    await user.click(screen.getByRole('button', { name: 'R+3' }))
    expect(screen.getByText('1 chambre × 4 niveaux = 4 chambres')).toBeInTheDocument()
    expect(screen.getByText('1 salle d’eau × 4 niveaux = 4 salles d’eau')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'RDC' }))
    expect(bedrooms).toHaveValue(1)
    expect(bathrooms).toHaveValue(1)
    const soil = screen.getByLabelText(/Nature du sol/)
    await user.selectOptions(soil, 'pente_forte')
    expect(soil).toHaveAccessibleDescription(/soutènement/)
    expect(
      screen.getByRole('link', { name: /Décrire le mur de soutènement/ }).getAttribute('href'),
    ).toContain('nature_sol=pente_forte')
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    expect(calls).toBe(0)
  })

  it('limite les pièces selon les niveaux, la surface et les autres pièces sans écraser la saisie', async () => {
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const bedrooms = await screen.findByLabelText(/^Chambres/)
    const bathrooms = screen.getByLabelText(/^Salles d’eau et WC/)
    expect(bedrooms).toHaveAttribute('max', '2')
    expect(bathrooms).toHaveAttribute('max', '1')
    await user.click(screen.getByRole('button', { name: 'RDC' }))
    fireEvent.change(screen.getByLabelText(/Surface habitable/), { target: { value: '125' } })
    expect(bedrooms).toHaveAttribute('max', '5')
    expect(bathrooms).toHaveAttribute('max', '4')
    fireEvent.change(bedrooms, { target: { value: '6' } })
    expect(bedrooms).toHaveAccessibleDescription(/Pas plus de 5 chambres/)
    fireEvent.change(bedrooms, { target: { value: '3' } })
    fireEvent.change(bathrooms, { target: { value: '2' } })
    const surface = screen.getByLabelText(/Surface habitable/)
    fireEvent.change(surface, { target: { value: '48' } })
    expect(bathrooms).toHaveAttribute('max', '2')
    expect(screen.getByRole('slider', { name: 'Ajuster chambres' })).toHaveAttribute('max', '3')
    fireEvent.change(surface, { target: { value: '47' } })
    expect(bedrooms).toHaveValue(3)
    expect(bedrooms).toHaveAttribute('max', '2')
    expect(surface).toHaveAccessibleDescription(/48 m²/)
  })

  it('adapte les chambres à la surface par niveau jusqu’à une saisie manuelle ou une réinitialisation', async () => {
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const bedrooms = await screen.findByLabelText(/^Chambres/)
    const surface = screen.getByLabelText(/Surface habitable/)
    expect(bedrooms).toHaveValue(1)
    await user.click(screen.getByRole('button', { name: 'R+1' }))
    expect(bedrooms).toHaveValue(1)
    fireEvent.change(surface, { target: { value: '90' } })
    expect(screen.getByText('3 chambres × 2 niveaux = 6 chambres')).toBeInTheDocument()
    fireEvent.change(bedrooms, { target: { value: '2' } })
    fireEvent.change(surface, { target: { value: '240' } })
    expect(bedrooms).toHaveValue(2)
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    fireEvent.change(surface, { target: { value: '90' } })
    expect(bedrooms).toHaveValue(3)
  })

  it('réserve le RDC à la compacte et conserve la surface par niveau', async () => {
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const field = await screen.findByLabelText(/Surface habitable/)
    fireEvent.change(field, { target: { value: '100' } })
    const selector = screen.getByLabelText('Type de maison')
    await user.selectOptions(selector, 'Compacte')
    expect(screen.getByText('RDC uniquement')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'RDC' })).toHaveAttribute('aria-pressed', 'true')
    const third = screen.getByRole('button', { name: 'R+2' })
    expect(third).toBeDisabled()
    expect(field).toHaveValue(100)
    await user.selectOptions(selector, 'Nosy')
    expect(third).toBeEnabled()
    await user.click(third)
    expect(screen.getByText(/100 × 3 = 300 m²/)).toBeInTheDocument()
    fireEvent.change(field, { target: { value: '167' } })
    expect(field).toHaveAccessibleDescription(/40 à 500/)
  })
  it('valide les bornes avant tout appel', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () => {
        calls++
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    const surface = await screen.findByLabelText(/Surface habitable/)
    await user.clear(surface)
    await user.type(surface, '5')
    await user.click(screen.getByRole('button', { name: 'R+1' }))
    expect(screen.getByRole('button', { name: 'R+1' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByText('Le modèle accepte de 40 à 500.')).toBeInTheDocument()
    expect(surface).toHaveAccessibleDescription(/Le modèle accepte de 40 à 500/)
    expect(calls).toBe(0)
  })

  it('reporte les erreurs du serveur sur les champs', async () => {
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Invalide',
              fields: [{ field: 'nb_chambres', message: 'Trop de pièces.' }],
            },
          },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderPage(<SimulationPage />, '/simulation')
    await user.click(await screen.findByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByText('Trop de pièces.')).toBeInTheDocument()
    expect(screen.getByLabelText(/Chambres/)).toHaveAccessibleDescription(/Trop de pièces/)
  })

  it('préremplit le modèle choisi et affiche le calendrier sans paramètres complémentaires', async () => {
    let calls = 0
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', () => {
        calls++
        return HttpResponse.json(aiResult())
      }),
    )
    renderRoutes([{ path: '/simulation', element: <SimulationPage /> }], '/simulation?modele=Imerina')
    expect(await screen.findByLabelText(/Surface habitable/)).toHaveValue(72)
    expect(screen.getByRole('button', { name: 'R+1' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText(/^Chambres/)).toHaveValue(2)
    expect(screen.getByLabelText(/Toiture/)).toHaveValue('tuile')
    expect(screen.getByRole('group', { name: 'Nombre de niveaux' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Nature du sol/)).toBeInTheDocument()
    expect(screen.getByLabelText('Année de démarrage')).toBeInTheDocument()
    expect(screen.queryByText('Paramètres complémentaires')).toBeNull()
    expect(calls).toBe(0)
  })

  it('préremplit et estime depuis les paramètres de l’accueil (anciens liens)', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/ai/project', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(aiResult())
      }),
    )
    const { user } = renderRoutes(
      [{ path: '/simulation', element: <SimulationPage /> }],
      '/simulation?surface=140&levels=3&rooms=4&construction_type=beton_arme&roof_type=tuiles&finish_level=haut_standing&region=Boeny',
    )
    expect(await screen.findByRole('region', { name: 'Résultat de l’estimation' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Surface habitable/)).toHaveValue(46.666666666667)
    await user.click(screen.getByRole('tab', { name: 'Configuration' }))
    expect(screen.getByRole('button', { name: 'R+2' })).toHaveAttribute('aria-pressed', 'true')
    expect(body).toMatchObject({
      surface_habitable_m2: 140,
      nb_niveaux: 3,
      nb_chambres: 4,
      standing: 'haut_standing',
      region: 'Boeny',
      materiau_mur_principal: 'parpaing_creux',
      type_toiture: 'tuile',
    })
  })

  it('limite les pièces supplémentaires sans modifier les chambres enregistrées', () => {
    const catalog = aiCatalog()
    const { values } = classicInitial(catalog, new URLSearchParams('surface=40&rooms=9'))
    expect(classicSimulationInput(catalog, values)).toMatchObject({
      surface: 40,
      rooms: 10,
      ai_parameters: { details: { nb_chambres: 9 } },
    })
  })

  it('permet au client d’enregistrer la simulation', async () => {
    let saved: Record<string, unknown> = {}
    const { user, router } = renderAs(
      clientUser(),
      '/simulation',
      '/simulation',
      <SimulationPage />,
      [
        http.post('/api/v1/ai/project', () => HttpResponse.json(aiResult())),
        http.post('/api/v1/simulations', async ({ request }) => {
          saved = (await request.json()) as Record<string, unknown>
          return HttpResponse.json(simulation({ id: 'sim-9' }), { status: 201 })
        }),
      ],
      [{ path: '/simulations', element: <h1>Liste</h1> }],
    )
    await user.click(await screen.findByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByText('245 700 000 Ar', { exact: false })).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Nom de la simulation/), '  Villa  ')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/simulations'))
    expect(saved).toMatchObject({
      house_model: 'Fihavanana',
      label: 'Villa',
      surface: 125,
      levels: 4,
      rooms: 6,
      construction_type: 'maconnerie_briques',
      roof_type: 'tole',
      finish_level: 'haut_standing',
      region: 'Analamanga',
      ai_parameters: {
        region: 'Analamanga',
        materiau_mur_principal: 'brique_cuite',
        type_toiture: 'tole_bac_prelaquee',
        details: {
          annee: firstStartMonth().year,
          mois_demarrage: firstStartMonth().month,
          nb_chambres: 4,
          nature_sol: 'laterite_ferme',
        },
      },
    })
  })
})

describe('Page de simulation selon la session', () => {
  const open = (account: SessionUser | null) => {
    if (account) setCsrfCookie()
    server.use(
      http.post('/api/v1/auth/refresh', () =>
        account ? HttpResponse.json(authenticated(account)) : new HttpResponse(null, { status: 401 }),
      ),
      http.post('/api/v1/ai/project', () => HttpResponse.json(aiResult())),
      http.post('/api/v1/simulations', () => HttpResponse.json(simulation({ id: 'sim-9' }), { status: 201 })),
    )
    return renderRoutes(
      [
        { element: <SimulationLayout />, children: [{ path: '/simulation', element: <SimulationPage /> }] },
        { path: '*', element: <p>autre page</p> },
      ],
      '/simulation',
    )
  }

  it('visiteur : menu public et invitation à se connecter', async () => {
    open(null)
    expect(await screen.findByRole('heading', { name: 'Simulation de construction' })).toBeInTheDocument()
    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('link', { name: 'Connexion' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Menu du profil' })).not.toBeInTheDocument()
  })

  it('client : reste dans son espace et passe directement à la demande d’étude', async () => {
    const { user, router } = open(clientUser())
    expect(await screen.findByRole('heading', { name: 'Simulation de construction' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Menu du profil' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Fonctionnalités' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.queryByTestId('fond-plan')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Simuler mon projet' }))
    await user.click(await screen.findByRole('button', { name: 'Enregistrer et demander une étude' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/demandes/nouvelle'))
    expect(router.state.location.search).toBe('?simulation=sim-9')
  })

  it('ingénieur : estimation sans enregistrement', async () => {
    const { user } = open(engineerUser())
    await user.click(await screen.findByRole('button', { name: 'Simuler mon projet' }))
    expect(await screen.findByRole('region', { name: 'Résultat de l’estimation' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Créez un compte' })).not.toBeInTheDocument()
  })
})

describe('Mes simulations', () => {
  it('affiche les rendus du catalogue et filtre les modèles enregistrés et les anciens aperçus', async () => {
    const sims = [
      simulation({ id: 'villa', label: 'Ivato', house_model: 'Nosy' }),
      simulation({
        id: 'ancien',
        label: 'Ancien',
        house_model: null,
        surface: 64,
        levels: 1,
        finish_level: 'standard',
        roof_type: 'tole',
      }),
    ]
    const { user } = renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json(sims)),
    ])
    expect(await screen.findByRole('img', { name: 'Villa moderne' })).toHaveAttribute(
      'src',
      '/maisons/Nosy.webp',
    )
    expect(screen.getByRole('img', { name: 'Maison compacte' })).toHaveAttribute(
      'src',
      '/maisons/Compacte.webp',
    )
    await user.selectOptions(screen.getByLabelText('Type de maison'), 'Compacte')
    expect(screen.queryByText('Ivato')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Liste' }))
    expect(screen.getByText(/Maison compacte \(aperçu indicatif\)/)).toBeInTheDocument()
  })

  it('liste, propose une demande et supprime', async () => {
    let deleted = ''
    const sims = [simulation(), simulation({ id: 'sim-2', label: null })]
    const { user } = renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json(deleted ? sims.slice(1) : sims)),
      http.delete('/api/v1/simulations/:id', ({ params }) => {
        deleted = String(params.id)
        return new HttpResponse(null, { status: 204 })
      }),
    ])
    expect(await screen.findByRole('link', { name: 'Maison familiale' })).toBeInTheDocument()
    expect(screen.getByText('Simulation sans nom')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Créer une demande' })[0]).toHaveAttribute(
      'href',
      '/demandes/nouvelle?simulation=sim-1',
    )
    await user.click(screen.getByRole('button', { name: 'Actions pour Maison familiale' }))
    await user.click(screen.getByRole('menuitem', { name: 'Supprimer' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Maison familiale' })).not.toBeInTheDocument(),
    )
    expect(deleted).toBe('sim-1')
  })

  it('recherche, trie et limite la comparaison à trois simulations', async () => {
    const sims = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((label, i) =>
      simulation({ id: `sim-${i}`, label, surface: 100 - i }),
    )
    const { user } = renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json(sims)),
    ])
    for (const name of ['Alpha', 'Bravo', 'Charlie'])
      await user.click(await screen.findByLabelText(`Comparer ${name}`))
    expect(screen.getByLabelText('Comparer Delta')).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Comparer' })).toHaveAttribute(
      'href',
      '/simulations/comparer?ids=sim-0,sim-1,sim-2',
    )
    await user.selectOptions(screen.getByLabelText('Trier par'), 'surface')
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Delta')
    await user.type(screen.getByLabelText('Rechercher une simulation'), 'introuvable')
    expect(await screen.findByText('Aucun résultat')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }))
    expect(screen.getByText('Alpha')).toBeInTheDocument()
  })

  it('compare sans désigner de meilleure simulation', async () => {
    renderAs(
      clientUser(),
      '/simulations/comparer?ids=sim-1,sim-2',
      '/simulations/comparer',
      <CompareSimulationsPage />,
      [
        http.get('/api/v1/simulations', () =>
          HttpResponse.json([simulation(), simulation({ id: 'sim-2', label: 'Plus grande', surface: 200 })]),
        ),
      ],
    )
    expect(await screen.findByRole('rowheader', { name: /Surface habitable \(valeurs/ })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Toiture' })).toBeInTheDocument()
    expect(screen.queryByText(/meilleure|recommandée/i)).not.toBeInTheDocument()
  })

  it('montre le détail par onglets et renomme', async () => {
    let current = simulation()
    let body: Record<string, unknown> = {}
    const { user } = renderAs(
      clientUser(),
      '/simulations/sim-1?onglet=budget',
      '/simulations/:id',
      <SimulationDetailPage />,
      [
        http.get('/api/v1/simulations/sim-1', () => HttpResponse.json(current)),
        http.put('/api/v1/simulations/sim-1', async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          current = { ...current, label: 'Maison bis' }
          return HttpResponse.json(current)
        }),
      ],
    )
    expect(await screen.findByText('Référentiel de coûts de la plateforme')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Budget' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('button', { name: 'Actions pour Maison familiale' }))
    await user.click(screen.getByRole('menuitem', { name: 'Renommer ou modifier' }))
    const name = within(await screen.findByRole('dialog')).getByLabelText('Nom de la simulation')
    await user.clear(name)
    await user.type(name, 'Maison bis')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Maison bis' })).toBeInTheDocument()
    expect(body).toMatchObject({ label: 'Maison bis', surface: current.surface })
  })

  it('affiche un état vide', async () => {
    renderAs(clientUser(), '/simulations', '/simulations', <MySimulationsPage />, [
      http.get('/api/v1/simulations', () => HttpResponse.json([])),
    ])
    expect(await screen.findByText('Aucune simulation')).toBeInTheDocument()
  })
})
