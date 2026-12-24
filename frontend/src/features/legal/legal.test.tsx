import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { AppShell } from '@/components/layout/AppShell'
import { RegisterPage } from '@/features/auth/RegisterPage'
import { routes } from '@/routes/router'
import { clientUser, renderAs } from '@/test/business'
import { terms, termsText } from '@/test/legal'
import { renderRoutes } from '@/test/render'
import { server } from '@/test/server'

import { LegalContent } from './LegalContent'
import { LegalSettingsPage } from './LegalSettingsPage'
import { nextVersion } from './labels'
import { parseInline, parseMarkdown } from './markdown'

const LEGAL = '/api/v1/legal/documents'
const ME = '/api/v1/users/me'
const notFound = () =>
  HttpResponse.json({ error: { code: 'not_found', message: 'Introuvable.' } }, { status: 404 })

// Les pages sont chargées à la demande : leur premier chargement ne compte pas dans les délais.
beforeAll(() => import('@/routes/pages'), 30_000)

describe('Markdown restreint', () => {
  it('reconnaît les 24 articles fournis, avec une ancre chacun', () => {
    const ids = parseMarkdown(termsText).flatMap((b) =>
      b.kind === 'heading' && b.text.startsWith('Article') ? [b.id] : [],
    )
    expect(ids).toEqual(Array.from({ length: 24 }, (_, i) => `article-${i + 1}`))
  })

  it('n’interprète ni HTML ni lien dangereux', () => {
    const text = '<img src=x onerror=alert(1)> [clic](javascript:alert(1)) **gras** [ok](https://iolty.mg)'
    const { container } = renderRoutes(
      [{ path: '/', element: <LegalContent blocks={parseMarkdown(text)} /> }],
      '/',
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://iolty.mg'])
    expect(screen.getByText('gras').tagName).toBe('STRONG')
    expect(parseInline('[x](//pirate.example)')).toEqual([{ kind: 'text', text: '[x](//pirate.example)' }])
  })

  it('distingue les titres identiques et propose le numéro suivant', () => {
    const ids = parseMarkdown('## Contact\n## Contact').map((b) => (b.kind === 'heading' ? b.id : ''))
    expect(ids).toEqual(['contact', 'contact-2'])
    expect(nextVersion([{ version: '1.2' }, { version: '1.10' }])).toBe('1.11')
    expect(nextVersion([])).toBe('1.0')
  })
})

describe('Page publique', () => {
  it('articles, sommaire, PDF, impression et anciennes versions', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    server.use(
      http.get(`${LEGAL}/terms/current`, () =>
        HttpResponse.json(terms({ version: '2.0', content: termsText })),
      ),
      http.get(`${LEGAL}/terms/versions`, () =>
        HttpResponse.json([terms({ version: '2.0' }), terms({ status: 'ARCHIVED', is_current: false })]),
      ),
    )
    // Lecture arrivée à l'article 3 : jsdom ne calcule aucune position.
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const n = Number(/^article-(\d+)$/.exec(this.id)?.[1] ?? 0)
      return new DOMRect(0, n <= 3 ? 0 : 900)
    })
    const { user } = renderRoutes(routes, '/legal/terms')
    expect(
      await screen.findByRole('heading', { level: 1, name: "Conditions générales d'utilisation" }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2, name: /^Article \d+/ })).toHaveLength(24)
    expect(screen.getByText(/Version 2\.0/, { selector: 'p' })).toHaveTextContent('1 décembre 2026')
    const contents = within(screen.getByRole('navigation', { name: 'Sommaire' }))
    expect(contents.getAllByRole('link')).toHaveLength(24)
    for (const link of contents.getAllByRole('link'))
      expect(document.getElementById(link.getAttribute('href')?.slice(1) ?? '')).not.toBeNull()
    expect(contents.getByRole('link', { name: /Article 3 / })).toHaveAttribute('aria-current', 'location')
    rect.mockRestore()
    expect(screen.getByRole('link', { name: 'Télécharger en PDF' })).toHaveAttribute(
      'href',
      '/api/v1/legal/documents/terms/pdf?version=2.0',
    )
    await user.click(screen.getByRole('button', { name: 'Imprimer' }))
    expect(print).toHaveBeenCalledOnce()
    expect(await screen.findByRole('link', { name: /Version 1\.0/ })).toHaveAttribute(
      'href',
      '/legal/terms/versions/1.0',
    )
  })

  it('signale une version archivée', async () => {
    server.use(
      http.get(`${LEGAL}/terms/versions/1.0`, () =>
        HttpResponse.json(terms({ status: 'ARCHIVED', is_current: false })),
      ),
    )
    renderRoutes(routes, '/legal/terms/versions/1.0')
    expect(await screen.findByText(/n’est plus en vigueur/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Lire la version actuelle' })).toHaveAttribute(
      'href',
      '/legal/terms',
    )
  })

  it('document non publié, puis panne du serveur', async () => {
    server.use(http.get(`${LEGAL}/privacy/current`, notFound))
    const { unmount } = renderRoutes(routes, '/legal/privacy')
    expect(await screen.findByText('Ce document n’est pas publié')).toBeInTheDocument()
    unmount()
    server.use(
      http.get(`${LEGAL}/notice/current`, () =>
        HttpResponse.json({ error: { code: 'forbidden', message: 'Panne simulée.' } }, { status: 403 }),
      ),
    )
    renderRoutes(routes, '/legal/notice')
    expect(await screen.findByRole('alert')).toHaveTextContent('Panne simulée.')
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})

describe('Inscription', () => {
  const fill = async (user: ReturnType<typeof renderRoutes>['user']) => {
    await user.type(screen.getByLabelText('Prénom'), 'Hery')
    await user.type(screen.getByLabelText('Nom'), 'Rakoto')
    await user.type(screen.getByLabelText('Adresse email'), 'hery@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.type(screen.getByLabelText('Confirmation du mot de passe'), 'Construire-2026')
  }
  const submit = () => screen.getByRole('button', { name: 'Créer mon compte' })

  it('case décochée par défaut et obligatoire, sans consentement facultatif', async () => {
    const sent = vi.fn()
    server.use(
      http.post('/api/v1/auth/register', () => {
        sent()
        return HttpResponse.json({}, { status: 202 })
      }),
    )
    const { user } = renderRoutes([{ path: '/', element: <RegisterPage /> }], '/')
    const box = await screen.findByRole('checkbox', {
      name: 'J’ai lu et j’accepte les Conditions générales d’utilisation d’IOLTY.',
    })
    expect(box).not.toBeChecked()
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'politique de confidentialité' })).toHaveAttribute(
      'href',
      '/legal/privacy',
    )
    await fill(user)
    await user.click(submit())
    expect(await screen.findByText('Vous devez accepter les conditions d’utilisation.')).toBeInTheDocument()
    expect(sent).not.toHaveBeenCalled()
  })

  it('version changée pendant la saisie : case décochée et nouvelle version proposée', async () => {
    let latest = terms()
    const bodies: unknown[] = []
    server.use(
      http.get(`${LEGAL}/terms/current`, () => HttpResponse.json(latest)),
      http.post('/api/v1/auth/register', async ({ request }) => {
        const body = (await request.json()) as { terms_version_id: string }
        bodies.push(body.terms_version_id)
        return body.terms_version_id === 'v-terms-2'
          ? HttpResponse.json({}, { status: 202 })
          : HttpResponse.json(
              { error: { code: 'terms_outdated', message: 'Les conditions viennent de changer.' } },
              { status: 409 },
            )
      }),
    )
    const { user } = renderRoutes([{ path: '/', element: <RegisterPage /> }], '/')
    await user.click(await screen.findByRole('checkbox'))
    await fill(user)
    latest = terms({ id: 'v-terms-2', version: '2.0' })
    await user.click(submit())
    expect(await screen.findByText('Les conditions viennent de changer.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(screen.getByRole('link', { name: 'Conditions générales d’utilisation' })).toHaveAttribute(
      'href',
      '/legal/terms/versions/2.0',
    )
    await user.click(screen.getByRole('checkbox'))
    await user.click(submit())
    expect(await screen.findByText('Vérifiez votre boîte de réception')).toBeInTheDocument()
    expect(bodies).toEqual(['v-terms-1', 'v-terms-2'])
  })

  it('aucune version publiée : pas de case, inscription possible', async () => {
    let body: unknown
    server.use(
      http.get(`${LEGAL}/terms/current`, notFound),
      http.post('/api/v1/auth/register', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({}, { status: 202 })
      }),
    )
    const { user } = renderRoutes([{ path: '/', element: <RegisterPage /> }], '/')
    expect(await screen.findByText(/ne sont pas encore publiées/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByText('Vérifiez votre boîte de réception')).toBeInTheDocument()
    expect(body).toMatchObject({ accept_terms: false, terms_version_id: null })
  })
})

describe('Mise à jour des conditions', () => {
  const pending = {
    version_id: 'v-terms-2',
    code: 'terms',
    title: "Conditions générales d'utilisation",
    version: '2.0',
    effective_at: '2026-12-05T08:00:00Z',
    change_summary: 'Nouvel article 25.',
    first_acceptance: false,
  }
  const open = (accept = () => HttpResponse.json({})) => {
    let accepted = false
    const bodies: unknown[] = []
    const view = renderAs(clientUser(), '/espace', '/espace', <AppShell />, [
      http.get(`${ME}/legal/status`, () =>
        HttpResponse.json({ up_to_date: accepted, pending: accepted ? [] : [pending] }),
      ),
      http.post(`${ME}/legal/acceptances`, async ({ request }) => {
        bodies.push(await request.json())
        const response = accept()
        accepted = response.ok
        return response
      }),
      http.post('/api/v1/auth/logout', () => HttpResponse.json({})),
    ])
    return { ...view, bodies }
  }
  const dialog = () => screen.findByRole('dialog', { name: 'Mise à jour des conditions d’utilisation' })

  it('affiche la version, la date, le résumé et le lien, puis enregistre l’accord', async () => {
    const { user, bodies } = open()
    const box = within(await dialog())
    expect(box.getByText(/Version 2\.0, en vigueur depuis le 5 décembre 2026/)).toBeInTheDocument()
    expect(box.getByText('Nouvel article 25.')).toBeInTheDocument()
    expect(box.getByRole('link', { name: 'Lire le document complet' })).toHaveAttribute(
      'href',
      '/legal/terms/versions/2.0',
    )
    await user.click(box.getByRole('button', { name: 'Accepter et continuer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(bodies).toEqual([{ version_id: 'v-terms-2', source: 'TERMS_UPDATE' }])
  })

  it('montre l’erreur du serveur sans fermer la fenêtre', async () => {
    const { user } = open(() =>
      HttpResponse.json(
        { error: { code: 'version_not_current', message: 'Version dépassée.' } },
        { status: 409 },
      ),
    )
    await user.click(within(await dialog()).getByRole('button', { name: 'Accepter et continuer' }))
    expect(await screen.findByText('Version dépassée.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('le refus déconnecte', async () => {
    const { user } = open()
    await user.click(within(await dialog()).getByRole('button', { name: 'Refuser et se déconnecter' }))
    const confirmation = screen.getByRole('dialog', { name: 'Se déconnecter ?' })
    await user.click(within(confirmation).getByRole('button', { name: 'Annuler' }))
    expect(confirmation).not.toBeInTheDocument()
    await user.click(within(await dialog()).getByRole('button', { name: 'Refuser et se déconnecter' }))
    await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  })

  it('la consultation seule ferme la fenêtre et laisse un rappel', async () => {
    const { user, bodies } = open()
    await user.click(within(await dialog()).getByRole('button', { name: 'Continuer en consultation seule' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Consultation seule')).toBeInTheDocument()
    expect(bodies).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Revoir les conditions' }))
    expect(await dialog()).toBeInTheDocument()
  })
})

describe('Paramètres : informations légales', () => {
  const preference = (overrides = {}) => ({
    purpose: 'AI_MODEL_IMPROVEMENT',
    is_granted: false,
    updated_at: null,
    can_grant: true,
    history: [],
    ...overrides,
  })
  const acceptance = {
    id: 'a-1',
    code: 'terms',
    title: "Conditions générales d'utilisation",
    version: '1.0',
    accepted_at: '2026-12-02T08:00:00Z',
    acceptance_source: 'REGISTRATION',
    content_hash: 'a'.repeat(64),
  }
  const open = (preferences: unknown[], acceptances: unknown[]) => {
    const bodies: { is_granted: boolean }[] = []
    const view = renderAs(clientUser(), '/x', '/x', <LegalSettingsPage />, [
      http.get(`${ME}/legal/acceptances`, () => HttpResponse.json(acceptances)),
      http.get(`${ME}/privacy/preferences`, () => HttpResponse.json(preferences)),
      http.patch(`${ME}/privacy/preferences`, async ({ request }) => {
        const body = (await request.json()) as { is_granted: boolean }
        bodies.push(body)
        return HttpResponse.json([
          preference({
            is_granted: body.is_granted,
            history: [{ ...body, decided_at: '2026-12-03T08:00:00Z', notice_version: '1.0' }],
          }),
        ])
      }),
    ])
    return { ...view, bodies }
  }

  it('documents, historique, version de l’application', async () => {
    open([preference()], [acceptance])
    const row = await screen.findByRole('link', { name: /utilisation, version 1\.0/ })
    expect(row).toHaveAttribute('href', '/legal/terms/versions/1.0')
    expect(screen.getByText(/À l’inscription/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Licences des logiciels tiers' })).toHaveAttribute(
      'href',
      '/legal/licenses',
    )
    expect(screen.getByText(/^\d+\.\d+\.\d+$/)).toBeInTheDocument()
  })

  it('accord facultatif éteint par défaut, donné puis retiré', async () => {
    const { user, bodies } = open([preference()], [])
    const toggle = await screen.findByRole('switch', { name: 'Améliorer les modèles d’estimation' })
    expect(toggle).not.toBeChecked()
    await user.click(toggle)
    await waitFor(() => expect(toggle).toBeChecked())
    expect(screen.getByText(/Accord donné le/)).toBeInTheDocument()
    await user.click(toggle)
    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(bodies.map((b) => b.is_granted)).toEqual([true, false])
    expect(screen.getByText('Aucune acceptation enregistrée.')).toBeInTheDocument()
  })

  it('accord impossible sans politique de confidentialité publiée', async () => {
    open([preference({ can_grant: false })], [])
    expect(await screen.findByRole('switch')).toBeDisabled()
    expect(screen.getByText(/Disponible après la publication/)).toBeInTheDocument()
  })
})
