import type { Quote, QuoteLine } from '../business/types'

export const OTHER_LOT = 'Autres prestations'

/** Prestations regroupées par lot du catalogue, dans l'ordre du devis. */
export function lotsOf(lines: QuoteLine[]): { name: string; lines: QuoteLine[]; total: number }[] {
  const lots = new Map<string, QuoteLine[]>()
  for (const line of lines) {
    const name = line.category ?? OTHER_LOT
    lots.set(name, [...(lots.get(name) ?? []), line])
  }
  return [...lots].map(([name, own]) => ({
    name,
    lines: own,
    total: own.reduce((sum, l) => sum + l.amount, 0),
  }))
}

export interface LineChange {
  kind: 'ajoutee' | 'supprimee' | 'modifiee'
  designation: string
  before: QuoteLine | null
  after: QuoteLine | null
  gap: number
}

/** Écarts entre deux versions ; une prestation est reconnue à sa désignation et à son unité. */
export function compareQuotes(previous: Quote, current: Quote): LineChange[] {
  const left = [...previous.lines]
  const changes: LineChange[] = []
  for (const after of current.lines) {
    const index = left.findIndex((l) => l.designation === after.designation && l.unit === after.unit)
    const before = index >= 0 ? (left.splice(index, 1)[0] ?? null) : null
    if (!before)
      changes.push({ kind: 'ajoutee', designation: after.designation, before, after, gap: after.amount })
    else if (
      before.quantity !== after.quantity ||
      before.unit_price !== after.unit_price ||
      before.amount !== after.amount ||
      before.description !== after.description ||
      before.category !== after.category
    )
      changes.push({
        kind: 'modifiee',
        designation: after.designation,
        before,
        after,
        gap: after.amount - before.amount,
      })
  }
  return [
    ...changes,
    ...left.map((before) => ({
      kind: 'supprimee' as const,
      designation: before.designation,
      before,
      after: null,
      gap: -before.amount,
    })),
  ]
}

export const FILTERS = {
  verification: { label: 'Vérification interne', test: (q: Quote) => quoteStatus(q) === 'verification' },
  prets: { label: 'Prêts à transmettre', test: (q: Quote) => quoteStatus(q) === 'pret' },
  transmis: { label: 'Transmis au client', test: (q: Quote) => q.status === 'envoye' },
  examiner: {
    label: 'À examiner',
    test: (q: Quote) => (q.status === 'envoye' && !q.is_expired) || !!q.can_answer_amendment,
  },
  acceptes: { label: 'Acceptés', test: (q: Quote) => q.status === 'accepte' },
  revision: { label: 'En révision', test: (q: Quote) => q.status === 'revision_demandee' },
  refuses: { label: 'Refusés', test: (q: Quote) => q.status === 'refuse' },
  archives: {
    label: 'Archives',
    test: (q: Quote) => q.status === 'retire' || q.status === 'remplace' || q.is_expired,
  },
}

export function quoteStatus(q: Quote) {
  return q.is_expired ? 'expire' : q.status === 'brouillon' ? (q.review_state ?? 'brouillon') : q.status
}
