import { useState } from 'react'

import { formatDate, formatDateTime } from '@/lib/format'

import { MoreOptions } from '../planning/MoreOptions'
import { APPOINTMENT_STATUSES } from './handoverLabels'
import type { Handover } from './handoverTypes'

const DETAIL_LABELS: Record<string, string> = {
  appointment: 'Rendez-vous',
  delivery: 'Remise effective',
  reserves: 'Réserves',
  at: 'Date et heure',
  place: 'Lieu',
  minutes: 'Durée (minutes)',
  status: 'Statut',
  note: 'Note ou motif',
  private_note: 'Note interne',
  recipient: 'Client ou représentant',
  keys: 'Clés remises',
  no_keys_reason: 'Absence de clés',
  visited: 'Visite effectuée',
  documents: 'Documents remis',
  equipment: 'Équipements',
  controls: 'Contrôles techniques',
  balance_checked: 'Bilan vérifié',
  document: 'Pièces et informations',
  responsible: 'Responsable',
  due: 'Échéance',
  version: 'Version',
  prepared_at: 'Validation technique',
  acknowledged_at: 'Confirmation de remise',
  accepted_at: 'Acceptation finale',
  dispute: 'Contestation',
  delta_days: 'Écart (jours)',
  has_annex: 'Annexe',
  index: 'Réserve',
}

/** Horodatages posés par l'action elle-même : la date de l'événement les donne déjà. */
const STAMPS = ['confirmed_at', 'prepared_at', 'acknowledged_at', 'accepted_at']
const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

type HandoverChange = { field: string; before: unknown; after: unknown }

function eventChanges(details: Record<string, unknown>): HandoverChange[] {
  const raw = details.changes
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is HandoverChange => {
    if (item === null || typeof item !== 'object') return false
    return typeof (item as Record<string, unknown>).field === 'string'
  })
}

function changeFieldLabel(field: string): string {
  const parts = field.replace(/\[(\d+)\]/g, '.$1').split('.')
  const root = parts[0] ?? field
  const base = DETAIL_LABELS[root] ?? root
  // Le titre de l'événement dit déjà s'il s'agit du rendez-vous ou de la remise.
  if (parts.length === 2 && (root === 'appointment' || root === 'delivery'))
    return DETAIL_LABELS[parts[1] ?? ''] ?? base
  if (parts.length === 1) return base
  const [index, ...tail] = parts.slice(1)
  if (!index) return base
  if (/^\d+$/.test(index)) {
    const label = `${base} ${Number(index) + 1}`
    return tail.length ? `${label}, ${tail.map((part) => DETAIL_LABELS[part] ?? part).join(', ')}` : label
  }
  return [base, ...parts.slice(1)].map((part) => DETAIL_LABELS[part] ?? part).join(', ')
}

function handoverValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Non renseignée'
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (typeof value === 'string') {
    if (field.endsWith('.status') || field === 'status') return APPOINTMENT_STATUSES[value] ?? value
    if (field.endsWith('.at') || ['at', 'prepared_at', 'acknowledged_at', 'accepted_at'].includes(field)) {
      return formatDateTime(value)
    }
    if (field.endsWith('.due') || field === 'due') return formatDate(value)
    return value
  }
  if (Array.isArray(value))
    return value.length ? value.map((item) => handoverValue(field, item)).join(', ') : 'Aucun'
  if (typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'bigint') return value.toLocaleString('fr-FR')
  return 'Non renseignée'
}
/** Journal de la réception, replié : utile en cas de litige, pas au quotidien. */
export function ReceptionHistory({
  state,
  onDownload,
}: {
  state: Handover
  onDownload: (version: number) => void
}) {
  const [open, setOpen] = useState(false)
  if (!state.history.length) return null
  const versions = [
    ...new Set(state.history.filter((e) => e.label.includes('dossier publié')).map((e) => e.version)),
  ].filter((version) => version !== state.version)
  return (
    <MoreOptions title="Historique" open={open} onToggle={() => setOpen(!open)}>
      <ol className="divide-separator divide-y">
        {state.history.map((event) => {
          const changes = eventChanges(event.details).filter(
            ({ field, before, after }) =>
              !(isEmpty(before) && (isEmpty(after) || STAMPS.includes(field.split('.').pop() ?? ''))),
          )
          const changedLeaves = new Set(changes.map((change) => change.field.split('.').pop() ?? ''))
          const details = Object.entries(event.details).filter(
            ([key, value]) =>
              key !== 'changes' &&
              value != null &&
              value !== '' &&
              !changedLeaves.has(key) &&
              (key !== 'private_note' || state.manage) &&
              key in DETAIL_LABELS,
          )
          return (
            <li key={event.revision} className="py-4 first:pt-0">
              <p className="text-body">{event.label}</p>
              <p className="text-footnote text-label-2">
                {event.actor}, {formatDateTime(event.at)}
              </p>
              {(details.length > 0 || changes.length > 0) && (
                <div className="text-footnote text-label-2 mt-2 grid gap-1 wrap-anywhere">
                  {details.map(([key, value]) => (
                    <p key={key}>
                      {DETAIL_LABELS[key]} : {key === 'index' ? Number(value) + 1 : handoverValue(key, value)}
                      {key === 'private_note' ? ' (interne)' : ''}
                    </p>
                  ))}
                  {changes.map((change, index) => (
                    <p key={`${change.field}-${index}`}>
                      {changeFieldLabel(change.field)} :{' '}
                      {!isEmpty(change.before) && (
                        <>
                          <s>{handoverValue(change.field, change.before)}</s>{' '}
                        </>
                      )}
                      {handoverValue(change.field, change.after)}
                    </p>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {versions.map((version) => (
        <button
          key={version}
          type="button"
          className="text-accent text-footnote mr-5 min-h-11 font-medium hover:underline"
          onClick={() => onDownload(version)}
        >
          Dossier version {version}
        </button>
      ))}
    </MoreOptions>
  )
}
