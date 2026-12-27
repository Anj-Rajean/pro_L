import { describe, expect, it } from 'vitest'

import { demand, project, quote, task } from '@/test/business'

import { demandAction, journeyOf, milestonesOf, todosOf, upcomingOf } from './journey'

const states = (...args: Parameters<typeof journeyOf>) => journeyOf(...args).map((s) => s.state)

describe('Parcours d’un dossier', () => {
  it('suit l’état réel, et saute la simulation si elle n’existe pas', () => {
    expect(states({ status: 'etude' }, false)).toEqual(['skipped', 'done', 'current', 'todo', 'todo', 'todo'])
    expect(states({ status: 'devis' }, true)).toEqual(['done', 'done', 'done', 'current', 'todo', 'todo'])
    expect(states({ status: 'acceptee' }, true, { status: 'en_cours' })[4]).toBe('current')
    expect(states({ status: 'acceptee' }, true, { status: 'termine' })[5]).toBe('current')
    expect(states({ status: 'acceptee' }, true, { status: 'cloture' })).toEqual(Array(6).fill('done'))
  })

  it('s’arrête sur une demande annulée ou non faisable', () => {
    expect(states({ status: 'non_faisable' }, true)[2]).toBe('stopped')
    expect(states({ status: 'annulee' }, true)[1]).toBe('stopped')
  })
})

describe('Suite à donner', () => {
  const sent = quote({ status: 'envoye', request_id: 'dem-1' })

  it('préfère le projet, puis le devis valide', () => {
    const d = demand({ status: 'devis' })
    expect(demandAction(d, { quotes: [sent], projects: [] })).toMatchObject({
      to: '/devis/q-1',
      expected: true,
    })
    expect(demandAction(d, { quotes: [{ ...sent, is_expired: true }], projects: [] }).to).toBe(
      '/demandes/dem-1',
    )
    expect(demandAction(d, { quotes: [sent], projects: [project({ request_id: 'dem-1' })] }).to).toBe(
      '/projets/p-1',
    )
  })

  it('ne retient que les décisions du client', () => {
    const items = todosOf({
      quotes: [sent, { ...sent, id: 'q-2', is_expired: true }, { ...sent, id: 'q-3', status: 'accepte' }],
      projects: [project({ status: 'termine' }), project({ id: 'p-2', status: 'en_cours' })],
    })
    expect(items.map((t) => t.to)).toEqual(['/devis/q-1', '/projets/p-1/reception'])
  })
})

describe('Prochains événements', () => {
  it('trie les dates à venir et écarte les dates passées', () => {
    const detail = project({
      status: 'en_cours',
      planned_end_date: '2027-06-30',
      tasks: [
        task({ id: 'j1', name: 'Dalle coulée', duration_days: 0, start_date: '2027-02-10' }),
        task({ id: 'j0', name: 'Passé', duration_days: 0, start_date: '2027-01-02' }),
      ],
    })
    expect(milestonesOf(detail, '2027-01-15').map((m) => m.name)).toEqual(['Dalle coulée'])
    const events = upcomingOf(
      {
        demands: [
          demand({ status: 'affectee', visit_planned_at: '2027-01-20T06:00:00Z' }),
          demand({ id: 'dem-2', status: 'affectee', visit_planned_at: '2027-01-10T06:00:00Z' }),
        ],
        quotes: [quote({ status: 'envoye', valid_until: '2027-02-01' })],
        projects: [detail],
      },
      '2027-01-15',
      new Date('2027-01-15T08:00:00Z'),
      detail,
    )
    expect(events.map((e) => e.type)).toEqual([
      'Visite technique',
      'Fin de validité du devis',
      'Jalon',
      'Fin prévisionnelle des travaux',
    ])
  })
})
