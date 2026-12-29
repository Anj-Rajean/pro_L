import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectDetail } from '@/features/business/types'
import { clientUser, engineerUser, project, renderRoutesAs, task } from '@/test/business'

import type { Handover } from './handoverTypes'
import { ProjectLayout } from './ProjectLayout'
import { ReceptionPage } from './ReceptionPage'

const slot = { at: '2027-06-03T07:00:00Z', place: 'Sur le chantier', minutes: 60, status: 'confirmed' }
const delivery = {
  at: '2027-06-03T07:30:00Z',
  recipient: 'Voahangy Randria',
  place: 'Sur le chantier',
  keys: 2,
  equipment: 'Pompe à eau',
}
const reserve = (status: string, extra: object = {}) => ({
  place: 'Cuisine',
  note: `Joint ${status}`,
  status,
  responsible: 'Hery Rabe',
  due: '2027-06-10',
  ...extra,
})

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:pv'), revokeObjectURL: vi.fn() }),
  )
})
afterEach(() => vi.unstubAllGlobals())

/** Le serveur reçoit les actions ; la page n'invente aucun état avant sa réponse. */
function open(role: 'client' | 'engineer', handover: Partial<Handover>, detail: Partial<ProjectDetail> = {}) {
  const sent: Record<string, unknown>[] = []
  const files: string[] = []
  const data = project({
    status: 'termine',
    actual_start_date: '2027-01-04',
    actual_end_date: '2027-06-01',
    handover: {
      revision: 4,
      version: 1,
      manage: role === 'engineer',
      owner: role === 'client',
      reserves: [],
      history: [],
      ...handover,
    },
    ...detail,
  })
  const record = async (request: Request) => {
    sent.push((await request.json()) as Record<string, unknown>)
    return HttpResponse.json(data)
  }
  const page = renderRoutesAs(
    role === 'client' ? clientUser() : engineerUser(),
    '/projets/p-1/reception',
    [
      {
        path: '/projets/:id',
        element: <ProjectLayout />,
        children: [{ path: 'reception', element: <ReceptionPage /> }],
      },
    ],
    [
      http.get('/api/v1/projects/p-1', () => HttpResponse.json(data)),
      http.get('/api/v1/projects/p-1/critical-path', () =>
        HttpResponse.json({ missing: [], total_days: null, start_date: null, end_date: null, tasks: [] }),
      ),
      http.post('/api/v1/projects/p-1/handover', ({ request }) => record(request)),
      http.post('/api/v1/projects/p-1/close', () => {
        sent.push({ action: 'close' })
        return HttpResponse.json(data)
      }),
      http.get('/api/v1/projects/p-1/handover/pdf', ({ request }) => {
        files.push(new URL(request.url).search)
        return new HttpResponse(new Blob(['%PDF']), { headers: { 'content-type': 'application/pdf' } })
      }),
    ],
  )
  const click = async (name: string) => page.user.click(await screen.findByRole('button', { name }))
  const dialog = async () => within(await screen.findByRole('dialog'))
  return { ...page, sent, files, click, dialog }
}

describe('Réception, côté ingénieur', () => {
  it('liste ce qui empêche la réception, avec un lien vers la tâche', async () => {
    open(
      'engineer',
      {},
      {
        status: 'en_cours',
        tasks: [task()],
        work_blockers: ['Fondations — à terminer', 'Dossier incomplet'],
      },
    )
    expect(await screen.findByText('Les travaux ne sont pas finis')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Fondations, à terminer' })).toHaveAttribute(
      'href',
      '/projets/p-1/planning?task=t-1',
    )
    expect(screen.getByText('Dossier incomplet')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Ajouter une réserve' })).toBeNull()
  })

  it('publie le dossier avec ses contrôles et refuse une annexe trop lourde', async () => {
    const { user, sent, click, dialog } = open('engineer', {})
    await click('Publier le dossier')
    const form = await dialog()
    await user.type(form.getByLabelText(/Contrôles effectués/), 'Structure et réseaux')
    await user.type(form.getByLabelText(/Pièces remises au client/), 'Plans')
    await user.click(form.getByLabelText(/J’ai vérifié le bilan final/))
    const heavy = new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'a.pdf', { type: 'application/pdf' })
    await user.upload(form.getByLabelText(/Annexe PDF/), heavy)
    await user.click(form.getByRole('button', { name: 'Publier' }))
    expect(await form.findByRole('alert')).toBeVisible()
    expect(sent).toEqual([])
    await user.upload(
      form.getByLabelText(/Annexe PDF/),
      new File(['abc'], 'b.pdf', { type: 'application/pdf' }),
    )
    await user.click(form.getByRole('button', { name: 'Publier' }))
    expect(await screen.findByText('Réception mise à jour.')).toBeInTheDocument()
    expect(sent).toEqual([
      {
        revision: 4,
        action: 'prepare',
        controls: 'Structure et réseaux',
        document: 'Plans',
        balance_checked: true,
        annex: btoa('abc'),
      },
    ])
  })

  it('suit une réserve : correction, vérification, réouverture', async () => {
    const { user, sent, click, dialog } = open('engineer', {
      reserves: [
        reserve('open'),
        reserve('corrected', { correction: 'Joint refait' }),
        reserve('verified', { verification: 'Contrôlé' }),
      ],
    })
    expect(await screen.findByText('2 réserves à lever')).toBeVisible()
    expect(screen.getByText('Correction : Joint refait')).toBeVisible()
    expect(screen.getByText('Vérification : Contrôlé')).toBeVisible()
    for (const [name, label, button] of [
      ['Signaler la correction', 'Ce qui a été fait', 'Enregistrer'],
      ['Valider la correction', 'Ce que vous avez vérifié', 'Valider'],
    ] as const) {
      await click(name)
      const form = await dialog()
      await user.type(form.getByLabelText(new RegExp(label)), 'Fait')
      await user.click(form.getByRole('button', { name: button }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    const [, last] = screen.getAllByRole('button', { name: 'Rouvrir' })
    if (!last) throw new Error('bouton absent')
    await user.click(last)
    const form = await dialog()
    await user.type(form.getByLabelText(/Ce qui reste à faire/), 'Fuite')
    await user.click(form.getByRole('button', { name: 'Rouvrir' }))
    await waitFor(() => expect(sent).toHaveLength(3))
    expect(sent.map((s) => `${String(s.action)}:${String(s.index)}`)).toEqual([
      'correct:0',
      'verify:1',
      'reopen:2',
    ])
  })

  it('propose un rendez-vous à l’heure de Madagascar', async () => {
    const { user, sent, click, dialog } = open('engineer', {
      prepared_at: '2027-06-01T08:00:00Z',
      address: 'Lot II A 45',
    })
    expect(await screen.findByText('Le rendez-vous est à fixer')).toBeVisible()
    await click('Proposer un rendez-vous')
    const form = await dialog()
    fireEvent.change(form.getByLabelText(/Date et heure/), { target: { value: '2027-06-03T10:00:00' } })
    expect(form.getByLabelText(/Lieu/)).toHaveValue('Lot II A 45')
    await user.type(form.getByLabelText(/Note interne/), 'Prévoir l’échelle')
    await user.click(form.getByRole('button', { name: 'Proposer' }))
    await waitFor(() =>
      expect(sent).toEqual([
        {
          revision: 4,
          action: 'propose',
          at: '2027-06-03T07:00:00.000Z',
          place: 'Lot II A 45',
          minutes: 60,
          private_note: 'Prévoir l’échelle',
        },
      ]),
    )
  })

  it('demande un motif pour changer, annuler ou signaler une absence', async () => {
    const { user, sent, click, dialog } = open('engineer', {
      prepared_at: '2027-06-01T08:00:00Z',
      appointment: slot,
    })
    await click('Changer la date')
    expect((await dialog()).getByLabelText(/Motif du changement/)).toBeRequired()
    await user.click((await dialog()).getByRole('button', { name: 'Annuler' }))
    await click('Signaler une absence')
    let form = await dialog()
    await user.type(form.getByLabelText(/Ce qui s’est passé/), 'Client absent')
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    await click('Annuler le rendez-vous')
    form = await dialog()
    await user.type(form.getByLabelText(/Motif/), 'Cyclone')
    await user.click(form.getByRole('button', { name: 'Annuler le rendez-vous' }))
    await waitFor(() => expect(sent.map((s) => s.action)).toEqual(['missed', 'cancel']))
  })

  it('enregistre puis rectifie la remise', async () => {
    const { user, sent, click, dialog } = open('engineer', {
      prepared_at: '2027-06-01T08:00:00Z',
      appointment: slot,
      delivery,
    })
    expect(await screen.findByText('Le client doit confirmer')).toBeVisible()
    await click('Rectifier la remise')
    const form = await dialog()
    expect(form.getByLabelText(/Nombre de clés/)).toHaveValue(2)
    await user.clear(form.getByLabelText(/Nombre de clés/))
    await user.type(form.getByLabelText(/Nombre de clés/), '3')
    await user.click(form.getByLabelText(/Visite finale effectuée/))
    await user.click(form.getByLabelText(/Documents remis/))
    await user.type(form.getByLabelText(/Motif de la rectification/), 'Clé oubliée')
    await user.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ action: 'rectify', keys: 3, visited: true, documents: true })
  })

  it('relance le procès-verbal et renvoie la notification de clôture', async () => {
    const first = open('engineer', { prepared_at: '2027-06-01T08:00:00Z', pdf_error: true })
    await first.click('Relancer la génération')
    await first.user.click((await first.dialog()).getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(first.sent).toEqual([{ action: 'close' }]))
    first.unmount()

    const closed = open(
      'engineer',
      { accepted_at: '2027-06-04T08:00:00Z', delivery, has_annex: true },
      { status: 'cloture', closed_at: '2027-06-04T08:00:00Z' },
    )
    expect(await screen.findByText('Projet clôturé', { selector: 'h2' })).toBeVisible()
    await closed.click('Télécharger le PV final')
    await closed.click('Annexe')
    await waitFor(() => expect(closed.files).toEqual(['?kind=pv&version=1', '?kind=annex&version=1']))
    await closed.click('Renvoyer la notification de clôture')
    await closed.user.click((await closed.dialog()).getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(closed.sent).toEqual([{ revision: 4, action: 'resend' }]))
  })

  it('télécharge une ancienne version depuis l’historique', async () => {
    const { click, files } = open('engineer', {
      version: 2,
      history: [
        {
          revision: 1,
          version: 1,
          label: 'Dossier publié',
          actor: 'Hery Rabe',
          at: '2027-06-01T08:00:00Z',
          details: {
            private_note: 'Voir le toit',
            index: 0,
            visited: true,
            changes: [
              { field: 'reserves[0].due', before: '2027-06-10', after: '2027-06-12' },
              { field: 'delivery.keys', before: 1, after: 2 },
              { field: 'reserves', before: ['a'], after: [] },
            ],
          },
        },
        {
          revision: 2,
          version: 1,
          label: 'Nouveau dossier publié',
          actor: 'Hery Rabe',
          at: '2027-06-02T08:00:00Z',
          details: {},
        },
      ],
    })
    await click('Historique')
    expect(screen.getByText('Note interne : Voir le toit (interne)')).toBeVisible()
    expect(screen.getByText(/Réserves 1, Échéance/)).toBeVisible()
    expect(screen.getByText(/^Clés remises/)).toBeVisible()
    await click('Dossier version 1')
    await waitFor(() => expect(files).toEqual(['?kind=draft&version=1']))
  })
})

describe('Réception, côté client', () => {
  it('confirme la date proposée ou en propose une autre', async () => {
    const { user, sent, click, dialog } = open('client', {
      prepared_at: '2027-06-01T08:00:00Z',
      appointment: { ...slot, status: 'proposed', note: 'Venez avec vos papiers' },
    })
    expect(await screen.findByText('Cette date vous convient ?')).toBeVisible()
    expect(screen.getByText('Venez avec vos papiers')).toBeVisible()
    await click('Confirmer le rendez-vous')
    await user.click((await dialog()).getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(sent).toEqual([{ revision: 4, action: 'confirm' }]))
    await click('Proposer une autre date')
    const form = await dialog()
    fireEvent.change(form.getByLabelText(/Date et heure/), { target: { value: '2027-06-05T09:00:00' } })
    await user.click(form.getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(sent[1]).toMatchObject({ action: 'counter', at: '2027-06-05T06:00:00.000Z' }))
  })

  it('exige la case cochée avant de confirmer les éléments reçus', async () => {
    const { user, sent, click, dialog } = open('client', {
      prepared_at: '2027-06-01T08:00:00Z',
      delivery,
    })
    await click('Confirmer les éléments reçus')
    const form = await dialog()
    await user.click(form.getByRole('button', { name: 'Confirmer' }))
    expect(await form.findByText('Cochez la case après avoir vérifié.')).toBeVisible()
    expect(sent).toEqual([])
    await user.click(form.getByLabelText('J’ai reçu les clés et les éléments indiqués'))
    await user.click(form.getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(sent).toEqual([{ revision: 4, action: 'acknowledge' }]))
  })

  it('conteste une pièce, signale un défaut, puis réclame après la clôture', async () => {
    const first = open('client', { prepared_at: '2027-06-01T08:00:00Z', delivery, dispute: 'Plan manquant' })
    expect(await screen.findByText(/Dossier contesté par le client. Plan manquant/)).toBeVisible()
    await first.click('Contester une pièce')
    let form = await first.dialog()
    await first.user.type(form.getByLabelText(/Ce qui ne convient pas/), 'Plan absent')
    await first.user.click(form.getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(first.sent).toHaveLength(1))
    await first.click('Signaler un défaut')
    form = await first.dialog()
    await first.user.type(form.getByLabelText(/Emplacement/), 'Salon')
    await first.user.type(form.getByLabelText(/Le défaut constaté/), 'Fissure')
    await first.user.click(form.getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(first.sent.map((s) => s.action)).toEqual(['dispute', 'defect']))
    first.unmount()

    const closed = open(
      'client',
      { accepted_at: '2027-06-04T08:00:00Z', delivery },
      { status: 'cloture', closed_at: '2027-06-04T08:00:00Z' },
    )
    await closed.click('Déposer une réclamation')
    form = await closed.dialog()
    await closed.user.type(form.getByLabelText(/Votre réclamation/), 'Infiltration')
    await closed.user.click(form.getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(closed.sent).toEqual([{ revision: 4, action: 'claim', note: 'Infiltration' }]))
  })
})
