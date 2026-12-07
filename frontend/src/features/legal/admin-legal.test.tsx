import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { describe, expect, it } from 'vitest'

import { RequirePermission } from '@/routes/guards'
import { renderAdmin } from '@/test/admin'
import { adminVersion } from '@/test/legal'

import { AdminLegalPage } from './AdminLegalPage'
import { AdminLegalVersionPage } from './AdminLegalVersionPage'
import type { AdminVersionDetail } from './types'

const API = '/api/v1/admin/legal'
const ALL = [
  'legal.documents.read',
  'legal.documents.create',
  'legal.documents.update',
  'legal.documents.publish',
  'legal.documents.archive',
  'legal.acceptances.read_all',
  'legal.statistics.read',
]
const READ = ['legal.documents.read']

const documents = [
  {
    id: 'doc-terms',
    code: 'terms',
    title: 'CGU',
    document_type: 'TERMS_OF_SERVICE',
    versions: [adminVersion({ id: 'v-1' })],
  },
]

const list = (perms: string[], handlers: RequestHandler[] = []) =>
  renderAdmin('/admin/documents-juridiques', '/admin/documents-juridiques', <AdminLegalPage />, perms, [
    ...handlers,
    http.get(`${API}/documents`, () => HttpResponse.json(documents)),
    http.get(`${API}/statistics`, () =>
      HttpResponse.json([
        {
          code: 'terms',
          title: 'CGU',
          current_version: '1.0',
          active_users: 4,
          up_to_date: 3,
          pending: 1,
          rate: 0.75,
        },
      ]),
    ),
  ])

describe('Liste des documents juridiques', () => {
  it('affiche états et statistiques', async () => {
    list(ALL)
    expect(await screen.findByText('Brouillon')).toBeInTheDocument()
    expect(await screen.findByText('Comptes à jour : 3 sur 4. En attente : 1.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ouvrir la version 1.0' })).toHaveAttribute(
      'href',
      '/admin/documents-juridiques/v-1',
    )
  })

  it('lecture seule sans les autres permissions', async () => {
    list(READ)
    expect(await screen.findByText('Brouillon')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Nouve/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Comptes à jour/)).not.toBeInTheDocument()
  })

  it('sans permission : accès refusé', async () => {
    const guarded = (
      <RequirePermission permission="legal.documents.read" fallback={<p>Refusé</p>}>
        <AdminLegalPage />
      </RequirePermission>
    )
    renderAdmin('/x', '/x', guarded, ['users.read'])
    expect(await screen.findByText('Refusé')).toBeInTheDocument()
  })

  it('une nouvelle version reprend le texte existant', async () => {
    let body: unknown
    const { user, router } = list(ALL, [
      http.get(`${API}/versions/v-1`, () => HttpResponse.json(adminVersion({ content: 'Texte source' }))),
      http.post(`${API}/documents/doc-terms/versions`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json(adminVersion({ id: 'v-2', version: '1.1' }), { status: 201 })
      }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Nouvelle version de CGU' }))
    const number = screen.getByLabelText('Numéro de version')
    expect(number).toHaveValue('1.1')
    await user.clear(number)
    await user.type(number, 'abc')
    await user.click(screen.getByRole('button', { name: 'Créer le brouillon' }))
    expect(await screen.findByText(/Format attendu/)).toBeInTheDocument()
    await user.clear(number)
    await user.type(number, '1.1')
    await user.click(screen.getByRole('button', { name: 'Créer le brouillon' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/documents-juridiques/v-2'))
    expect(body).toEqual({ version: '1.1', content: 'Texte source', requires_acceptance: true })
  })

  it('crée un document et montre un code déjà pris', async () => {
    const { user } = list(ALL, [
      http.post(`${API}/documents`, () =>
        HttpResponse.json({ error: { code: 'code_taken', message: 'Code déjà utilisé.' } }, { status: 409 }),
      ),
    ])
    await user.click(await screen.findByRole('button', { name: 'Nouveau document' }))
    await user.type(screen.getByLabelText('Titre'), 'CGU pro')
    await user.type(screen.getByLabelText('Code'), 'terms')
    await user.click(screen.getByRole('button', { name: 'Créer le document' }))
    expect(await screen.findByText('Code déjà utilisé.')).toBeInTheDocument()
  })
})

describe('Version d’un document', () => {
  const open = (initial: AdminVersionDetail, perms = ALL) => {
    let current = initial
    const calls: { path: string; body: unknown }[] = []
    const view = renderAdmin(
      '/admin/documents-juridiques/v-1',
      '/admin/documents-juridiques/:id',
      <AdminLegalVersionPage />,
      perms,
      [
        http.get(`${API}/versions/v-1`, () => HttpResponse.json(current)),
        http.patch(`${API}/versions/v-1`, async ({ request }) => {
          const body = (await request.json()) as Partial<AdminVersionDetail>
          calls.push({ path: 'patch', body })
          current = { ...current, ...body, content_hash: 'b'.repeat(64) }
          return HttpResponse.json(current)
        }),
        http.post(`${API}/versions/v-1/publish`, async ({ request }) => {
          calls.push({ path: 'publish', body: await request.json() })
          current = {
            ...current,
            status: 'PUBLISHED',
            is_current: true,
            effective_at: '2026-12-07T08:00:00Z',
            published_at: '2026-12-07T08:00:00Z',
          }
          return HttpResponse.json(current)
        }),
        http.post(`${API}/versions/v-1/archive`, () => {
          calls.push({ path: 'archive', body: null })
          current = { ...current, status: 'ARCHIVED' }
          return HttpResponse.json(current)
        }),
        http.get(`${API}/versions/v-1/acceptances`, () =>
          HttpResponse.json({
            items: [
              {
                user_id: 'u-1',
                user_name: 'Voahangy Randria',
                email: 'v@iolty.mg',
                accepted_at: '2026-12-07T09:00:00Z',
                acceptance_source: 'TERMS_UPDATE',
              },
            ],
            total: 1,
            page: 1,
            page_size: 20,
          }),
        ),
      ],
    )
    return { ...view, calls }
  }

  it('modifie, prévisualise, puis publie après confirmation de la relecture', async () => {
    const { user, calls } = open(adminVersion({ id: 'v-1' }))
    const text = await screen.findByLabelText('Texte du document')
    await user.clear(text)
    await user.type(text, '## Nouveau titre')
    expect(screen.getByRole('button', { name: 'Publier…' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Aperçu' }))
    const preview = within(screen.getByRole('region', { name: 'Aperçu du document' }))
    expect(preview.getByRole('heading', { name: 'Nouveau titre' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Entrée en vigueur'), '2020-01-01T08:00')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Brouillon enregistré.')).toBeInTheDocument()
    expect(calls[0]?.body).toMatchObject({
      content: '## Nouveau titre',
      change_summary: null,
      effective_at: '2020-01-01T08:00:00+03:00',
    })

    await user.click(screen.getByRole('button', { name: 'Publier…' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('button', { name: 'Publier' })).toBeDisabled()
    await user.click(dialog.getByRole('checkbox', { name: /relu et validé juridiquement/ }))
    await user.click(dialog.getByRole('button', { name: 'Publier' }))
    expect(await screen.findByText('Version publiée.')).toBeInTheDocument()
    // L'empreinte envoyée est celle du texte enregistré et relu.
    expect(calls[1]?.body).toEqual({ legal_review_confirmed: true, content_hash: 'b'.repeat(64) })
    expect(screen.queryByLabelText('Texte du document')).not.toBeInTheDocument()
    expect(await screen.findByText('Voahangy Randria')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Archiver' })).not.toBeInTheDocument()
  })

  it('bloque la publication d’un texte incomplet', async () => {
    open(adminVersion({ id: 'v-1', content: '[À COMPLÉTER : adresse]' }))
    expect(await screen.findByText(/ne peut pas être publié en l’état/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publier…' })).toBeDisabled()
  })

  it('annule une publication programmée', async () => {
    const { user, calls } = open(
      adminVersion({
        id: 'v-1',
        status: 'SCHEDULED',
        effective_at: '2099-01-01T08:00:00Z',
        published_at: '2026-12-07T08:00:00Z',
      }),
    )
    await user.click(await screen.findByRole('button', { name: 'Annuler la programmation' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archiver' }))
    expect(await screen.findByText('Version archivée.')).toBeInTheDocument()
    expect(calls.map((c) => c.path)).toEqual(['archive'])
  })

  it('lecture seule : ni édition, ni publication, ni archivage', async () => {
    open(adminVersion({ id: 'v-1' }), READ)
    expect(await screen.findByText(/Empreinte SHA-256/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Publier|Archiver/ })).not.toBeInTheDocument()
  })
})
