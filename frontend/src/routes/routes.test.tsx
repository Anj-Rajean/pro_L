import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeAll, describe, expect, it } from 'vitest'

import { simulation } from '@/test/business'
import { permissions, profile, roles, userDetail } from '@/test/fixtures'
import { authenticated, renderRoutes, sessionUser, setCsrfCookie } from '@/test/render'
import { server } from '@/test/server'

import { routes } from './router'

const ALL_ADMIN = [
  'stats.read',
  'users.read',
  'users.create',
  'users.update',
  'users.suspend',
  'users.activate',
  'users.change_role',
  'sessions.revoke',
  'mfa.reset',
  'roles.read',
  'roles.manage',
  'permissions.manage',
  'audit.read',
  'policy.manage',
]

const stats = {
  total_users: 12,
  by_role: [
    { key: 'CLIENT', label: 'Client', count: 9 },
    { key: 'ADMIN', label: 'Administrateur', count: 1 },
  ],
  by_status: [{ key: 'active', label: 'Actif', count: 11 }],
  mfa_enabled: 4,
  mfa_rate: 0.333,
  active_sessions: 5,
  registrations_last_30_days: [
    { day: '2026-12-04', count: 1 },
    { day: '2026-12-05', count: 3 },
  ],
  logins_last_7_days: [{ day: '2026-12-05', count: 7 }],
  failed_logins_last_7_days: 2,
  pending_invitations: 1,
}

function mockApi(user = sessionUser()) {
  setCsrfCookie()
  server.use(
    http.post('/api/v1/auth/refresh', () => HttpResponse.json(authenticated(user))),
    http.post('/api/v1/auth/logout', () => new HttpResponse(null, { status: 204 })),
    http.get('/api/v1/users/me', () => HttpResponse.json(profile())),
    http.get('/api/v1/auth/mfa/status', () =>
      HttpResponse.json({
        enabled: false,
        enabled_at: null,
        required_by_role: false,
        recovery_codes_remaining: 0,
      }),
    ),
    http.get('/api/v1/users/me/sessions', () => HttpResponse.json([])),
    http.get('/api/v1/users/me/login-history', () =>
      HttpResponse.json([
        {
          id: 'h',
          created_at: '2026-12-05T08:00:00Z',
          success: false,
          reason: 'bad_credentials',
          ip_address: null,
          user_agent: null,
        },
      ]),
    ),
    http.get('/api/v1/users/me/notification-preferences', () =>
      HttpResponse.json({
        demand_updates: true,
        quote_updates: true,
        project_updates: true,
        product_news: false,
        security_alerts: true,
      }),
    ),
    http.get('/api/v1/admin/users/statistics', () => HttpResponse.json(stats)),
    http.get('/api/v1/admin/users', () =>
      HttpResponse.json({ items: [userDetail()], total: 1, page: 1, page_size: 20 }),
    ),
    http.get('/api/v1/admin/roles', () => HttpResponse.json(roles)),
    http.get('/api/v1/admin/permissions', () => HttpResponse.json(permissions)),
    http.get('/api/v1/admin/invitations', () =>
      HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20 }),
    ),
    http.get('/api/v1/admin/audit-logs', () =>
      HttpResponse.json({
        items: [
          {
            id: 'a1',
            created_at: '2026-12-05T08:00:00Z',
            action: 'admin.user_suspended',
            actor_id: 'x',
            actor_email: 'admin@iolty.mg',
            target_type: 'user',
            target_id: '0d6f0c9e-0000-4000-8000-000000000000',
            ip_address: '10.0.0.1',
            details: { reason: 'Test' },
          },
        ],
        total: 1,
        page: 1,
        page_size: 25,
      }),
    ),
    http.get('/api/v1/admin/security-policy', () =>
      HttpResponse.json({
        password_min_length: 12,
        lockout_threshold: 5,
        lockout_minutes: 15,
        require_email_verification: true,
        notify_new_device: true,
        updated_at: '2026-12-01T00:00:00Z',
      }),
    ),
  )
}

const admin = sessionUser({
  id: 'u-admin',
  role_kind: 'ADMIN',
  role_code: 'ADMIN',
  role_name: 'Administrateur',
  permissions: ALL_ADMIN,
  mfa_enabled: true,
})

// Les pages sont chargées à la demande : leur premier chargement ne compte pas dans les délais.
beforeAll(() => import('@/routes/pages'), 30_000)

describe('Routeur de l’application', () => {
  it('accueil public', async () => {
    renderRoutes(routes, '/')
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Combien coûtera votre maison ?',
      }),
    ).toBeInTheDocument()
    const main = within(screen.getByRole('main'))
    const header = within(screen.getByRole('banner'))
    expect(main.getByRole('link', { name: 'Adapter cette maison' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/simulation\?modele=/),
    )
    expect(main.getByRole('button', { name: 'Simuler mon projet' })).toBeInTheDocument()
    expect(header.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/connexion')
    expect(header.getByRole('link', { name: 'Commencer' })).toHaveAttribute('href', '/inscription')
    expect(main.getByRole('link', { name: 'Créer mon compte' })).toHaveAttribute('href', '/inscription')
    expect(header.getByRole('link', { name: 'Fonctionnalités' })).toHaveAttribute('href', '/#fonctionnalites')
  })

  it('pages d’état et 404', async () => {
    for (const [path, title] of [
      ['/conditions', "Conditions générales d'utilisation"],
      ['/contact', 'Contact et assistance'],
      ['/session-expiree', 'Session expirée'],
      ['/compte-suspendu', 'Compte suspendu'],
      ['/acces-refuse', 'Accès refusé'],
      ['/nimporte-quoi', 'Page introuvable'],
    ] as const) {
      const { unmount } = renderRoutes(routes, path)
      expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
      unmount()
    }
  })

  it.each([
    ['/admin', 'Tableau de bord'],
    ['/admin/utilisateurs', 'Utilisateurs'],
    ['/admin/invitations', 'Invitations'],
    ['/admin/roles', 'Rôles'],
    ['/admin/permissions', 'Matrice des permissions'],
    ['/admin/audit', 'Journal d’audit'],
    ['/admin/politique', 'Politique de sécurité'],
    ['/compte', 'Paramètres'],
    ['/compte/apparence', 'Apparence'],
    ['/compte/informations', 'Informations personnelles'],
    ['/compte/securite', 'Sécurité'],
    ['/compte/appareils', 'Appareils et sessions'],
    ['/compte/notifications', 'Notifications'],
  ])('administrateur : %s', async (path, title) => {
    mockApi(admin)
    renderRoutes(routes, path)
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('un administrateur connecté qui ouvre /connexion est renvoyé vers son espace', async () => {
    mockApi(admin)
    renderRoutes(routes, '/connexion')
    expect(await screen.findByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeInTheDocument()
  })

  it('client : espace personnel, administration refusée, profil professionnel réservé', async () => {
    mockApi()
    const { router } = renderRoutes(routes, '/espace')
    expect(await screen.findByRole('heading', { name: 'Bonjour, Voahangy' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Utilisateurs' })).not.toBeInTheDocument()
    await router.navigate('/admin/utilisateurs')
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument()
    await router.navigate('/compte/profil-professionnel')
    expect(await screen.findByText('Ce profil est réservé aux ingénieurs.')).toBeInTheDocument()
  })

  it('/admin sans statistiques : redirige vers les utilisateurs', async () => {
    mockApi(sessionUser({ role_kind: 'ADMIN', permissions: ['users.read'] }))
    renderRoutes(routes, '/admin')
    expect(await screen.findByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeInTheDocument()
  })

  it('menu mobile : navigation de travail', async () => {
    mockApi(admin)
    const { user } = renderRoutes(routes, '/compte')
    await user.click(await screen.findByRole('button', { name: 'Ouvrir le menu' }))
    const menu = screen.getByRole('dialog', { name: 'Menu' })
    await user.click(within(menu).getByRole('link', { name: 'Utilisateurs' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
  })

  it('menu du profil : identité, compte et déconnexion', async () => {
    mockApi(admin)
    const { user } = renderRoutes(routes, '/admin')
    await user.click(await screen.findByRole('button', { name: 'Menu du profil' }))
    const menu = screen.getByRole('menu', { name: 'Menu du profil' })
    expect(within(menu).getByText('client@iolty.mg')).toBeInTheDocument()
    expect(within(menu).getByText('Administrateur')).toBeInTheDocument()
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Mon profil', 'Paramètres', 'Se déconnecter'])
    await user.click(within(menu).getByRole('menuitem', { name: 'Paramètres' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Paramètres' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Menu du profil' }))
    await user.click(screen.getByRole('menuitem', { name: 'Se déconnecter' }))
    const confirmation = screen.getByRole('dialog', { name: 'Se déconnecter ?' })
    await user.click(within(confirmation).getByRole('button', { name: 'Annuler' }))
    expect(confirmation).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Menu du profil' }))
    await user.click(screen.getByRole('menuitem', { name: 'Se déconnecter' }))
    await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  })

  it('menu du profil : accès au profil', async () => {
    mockApi()
    const { user } = renderRoutes(routes, '/espace')
    await user.click(await screen.findByRole('button', { name: 'Menu du profil' }))
    await user.click(screen.getByRole('menuitem', { name: 'Mon profil' }))
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Informations personnelles' }),
    ).toBeInTheDocument()
  })

  it('paramètres : navigation des sections et apparence', async () => {
    mockApi()
    const { user } = renderRoutes(routes, '/compte/securite')
    const nav = await screen.findByRole('navigation', { name: 'Paramètres' })
    expect(within(nav).getByRole('link', { name: 'Sécurité' })).toHaveAttribute('aria-current', 'page')
    await user.click(within(nav).getByRole('link', { name: 'Apparence' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Apparence' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Système' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Sombre' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    await user.click(screen.getByRole('radio', { name: 'Système' }))
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('tableau de bord : indicateurs et graphiques avec tableau accessible', async () => {
    mockApi(admin)
    renderRoutes(routes, '/admin')
    expect(await screen.findByText('33 %')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Inscriptions — 30 derniers jours' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '1 invitation(s) en attente' })).toBeInTheDocument()
    const figure = screen.getByRole('figure', { name: /Connexions réussies/ })
    expect(within(figure).getByText('max. 7 connexion(s)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Utilisateurs 12' })).toHaveAttribute(
      'href',
      '/admin/utilisateurs',
    )
  })

  it('journal d’audit : filtres validés et détail', async () => {
    mockApi(admin)
    const { user } = renderRoutes(routes, '/admin/audit')
    await user.click(await screen.findByRole('button', { name: 'Compte suspendu' }))
    const dialog = screen.getByRole('dialog', { name: 'Compte suspendu' })
    expect(within(dialog).getByText(/"reason": "Test"/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Fermer la fenêtre' }))
    await user.type(screen.getByLabelText('Identifiant de la cible'), 'pas-un-uuid')
    expect(screen.getByText('Identifiant invalide.')).toBeInTheDocument()
  })

  it('politique de sécurité : bornes contrôlées puis enregistrement', async () => {
    mockApi(admin)
    let body: unknown = null
    server.use(
      http.patch('/api/v1/admin/security-policy', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({
          password_min_length: 14,
          lockout_threshold: 5,
          lockout_minutes: 15,
          require_email_verification: true,
          notify_new_device: false,
          updated_at: '2026-12-05T00:00:00Z',
        })
      }),
    )
    const { user } = renderRoutes(routes, '/admin/politique')
    const min = await screen.findByLabelText('Longueur minimale')
    await user.clear(min)
    await user.type(min, '8')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Minimum 10.')).toBeInTheDocument()
    await user.clear(min)
    await user.type(min, '14')
    await user.click(screen.getByRole('switch', { name: 'Alerte de nouvel appareil' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Politique de sécurité enregistrée.')).toBeInTheDocument()
    expect(body).toEqual({
      password_min_length: 14,
      lockout_threshold: 5,
      lockout_minutes: 15,
      require_email_verification: true,
      notify_new_device: false,
    })
  })

  it('rôles : création avec code validé, suppression interdite si des membres', async () => {
    mockApi(admin)
    let created: unknown = null
    server.use(
      http.post('/api/v1/admin/roles', async ({ request }) => {
        created = await request.json()
        return HttpResponse.json({ ...roles[1], id: 'r-new' }, { status: 201 })
      }),
    )
    const { user } = renderRoutes(routes, '/admin/roles')
    expect(await screen.findAllByText('Système')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Nouveau rôle' }))
    const dialog = screen.getByRole('dialog', { name: 'Nouveau rôle' })
    await user.type(within(dialog).getByLabelText('Code'), '1bad')
    await user.type(within(dialog).getByLabelText('Nom'), 'Conducteur de travaux')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findByText(/Majuscules, chiffres et _/)).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('Code'))
    await user.type(within(dialog).getByLabelText('Code'), 'conducteur_travaux')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() =>
      expect(created).toMatchObject({
        code: 'CONDUCTEUR_TRAVAUX',
        name: 'Conducteur de travaux',
        kind: 'ENGINEER',
        mfa_required: true,
      }),
    )
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
  })
})

describe('Modules métier : accès et navigation', () => {
  it('un client sans droit sur les projets est redirigé', async () => {
    mockApi(sessionUser({ permissions: ['profile.read', 'demands.read_own'] }))
    const { router } = renderRoutes(routes, '/projets')
    await waitFor(() => expect(router.state.location.pathname).toBe('/acces-refuse'))
  })

  it('une seule des permissions suffit et le menu ne duplique pas les liens', async () => {
    mockApi(
      sessionUser({ permissions: ['profile.read', 'demands.read_own', 'demands.create', 'simulations.run'] }),
    )
    server.use(http.get('/api/v1/demands', () => HttpResponse.json([])))
    renderRoutes(routes, '/demandes')
    expect(await screen.findByRole('heading', { name: 'Mes demandes' })).toBeInTheDocument()
    expect(await screen.findByText('Aucune demande')).toBeInTheDocument()
    const [nav] = screen.getAllByRole('navigation')
    if (!nav) throw new Error('navigation absente')
    expect(within(nav).getAllByRole('link', { name: 'Demandes' })).toHaveLength(1)
    expect(within(nav).getByRole('link', { name: 'Mes simulations' })).toHaveAttribute('href', '/simulations')
    expect(within(nav).queryByRole('link', { name: 'Projets' })).not.toBeInTheDocument()
  })

  it('l’espace client ne demande que les rubriques autorisées', async () => {
    mockApi(sessionUser({ permissions: ['profile.read', 'simulations.run', 'projects.read_own'] }))
    const asked: string[] = []
    const list = (name: string, rows: unknown[]) =>
      http.get(`/api/v1/${name}`, () => {
        asked.push(name)
        return HttpResponse.json(rows)
      })
    server.use(
      list('simulations', [simulation()]),
      list('projects', []),
      list('quotes', []),
      list('demands', []),
      http.get('/api/v1/notifications', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, page_size: 5, unread: 0 }),
      ),
    )
    renderRoutes(routes, '/espace')
    expect(await screen.findByRole('link', { name: 'Voir la simulation' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/simulations\/.+/),
    )
    expect(screen.getByRole('link', { name: 'Nouvelle simulation' })).toHaveAttribute('href', '/simulation')
    expect(screen.queryByRole('link', { name: 'Examiner le devis' })).not.toBeInTheDocument()
    expect(asked.sort()).toEqual(['projects', 'simulations'])
  })
})
