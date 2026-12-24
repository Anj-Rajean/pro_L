import { useState, type SubmitEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input, Textarea } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { apiBlob } from '@/lib/api'
import { saveBlob } from '@/lib/download'
import { formatDate, formatDateTime, toLocalInput } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { useProjectAction } from './useProjectAction'
import { useProjectContext } from './useProjectContext'

const dateValue = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 19)

const APPOINTMENT_STATUSES: Record<string, string> = {
  proposed: 'Proposé',
  confirmed: 'Confirmé',
  counter: 'Autre date proposée',
  missed: 'Non effectué',
  cancelled: 'Annulé',
  delivered: 'Remise effectuée',
}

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
  if (parts.length === 1) return base
  const [index, ...tail] = parts.slice(1)
  if (!index) return base
  if (/^\d+$/.test(index)) {
    const label = `${base} ${Number(index) + 1}`
    return tail.length ? `${label} — ${tail.map((part) => DETAIL_LABELS[part] ?? part).join(' / ')}` : label
  }
  return [base, ...parts.slice(1)].map((part) => DETAIL_LABELS[part] ?? part).join(' — ')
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
type FormKind =
  | 'prepare'
  | 'reserve'
  | 'propose'
  | 'counter'
  | 'deliver'
  | 'rectify'
  | 'dispute'
  | 'defect'
  | 'claim'
  | 'cancel'
  | 'missed'
  | 'correct'
  | 'verify'
  | 'reopen'

/** Un parcours conserve séparément le rendez-vous, la remise et l’accord sur le dossier. */
export function ReceptionPage() {
  const project = useProjectContext()
  const { user } = useAuth()
  const { notify } = useToast()
  const state = project.handover ?? {
    revision: 0,
    version: 0,
    reserves: [],
    history: [],
    manage: project.engineer.id === user?.id,
    owner: project.client.id === user?.id,
  }
  const [form, setForm] = useState<{ kind: FormKind; index?: number } | null>(null)
  const [decision, setDecision] = useState<'confirm' | 'acknowledge' | 'accept' | 'retry' | 'resend' | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [noKeys, setNoKeys] = useState(false)
  const [note, setNote] = useState('')
  const [formDate, setFormDate] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) => ({
    path: '/projects/' + project.id + '/handover',
    method: 'POST',
    body: { revision: state.revision, ...body },
  }))
  const accept = useProjectAction<undefined>(project.id, () => ({
    path: '/projects/' + project.id + '/reception',
    method: 'POST',
    body: { accepted: true, version: state.version, note: note.trim() || null },
  }))
  const retry = useProjectAction<undefined>(project.id, () => ({
    path: '/projects/' + project.id + '/close',
    method: 'POST',
  }))
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form) return
    const data = new FormData(event.currentTarget)
    const body: Record<string, unknown> = {
      action: form.kind,
      ...(form.index === undefined ? {} : { index: form.index }),
    }
    data.forEach((value, key) => {
      if (typeof value === 'string' && value.trim()) body[key] = value.trim()
    })
    for (const key of ['minutes', 'keys']) if (key in body) body[key] = Number(body[key])
    for (const key of ['balance_checked', 'visited', 'documents']) if (key in body) body[key] = true
    if (typeof body.at === 'string') body.at = new Date(body.at + '+03:00').toISOString()
    try {
      if (form.kind === 'prepare' && file) {
        if (file.size > 3 * 1024 * 1024) throw new Error('Le PDF doit faire moins de 3 Mo.')
        const bytes = new Uint8Array(await file.arrayBuffer())
        let binary = ''
        for (const byte of bytes) binary += String.fromCharCode(byte)
        body.annex = btoa(binary)
      }
      await action.mutateAsync(body)
      setForm(null)
      setNoKeys(false)
      setFile(null)
      setError(null)
      notify('Dossier de réception actualisé.')
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const download = async (kind = 'pv', version = state.version) => {
    try {
      saveBlob(
        await apiBlob(
          '/projects/' + project.id + '/handover/pdf?kind=' + kind + '&version=' + String(version),
        ),
        project.reference + '-reception-v' + String(version) + '.pdf',
      )
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const open = (kind: FormKind, index?: number) => {
    setForm({ kind, index })
    setError(null)
    setFile(null)
    setFormDate(dateValue())
  }
  const choose = (value: typeof decision) => {
    setDecision(value)
    setAgreed(false)
    setNote('')
  }
  const finished = ['termine', 'receptionne'].includes(project.status)
  const slot = state.appointment
  const slotDate = slot ? toLocalInput(slot.at).slice(0, 10) : ''
  const replanning =
    form?.kind === 'propose' && Boolean(slot && ['confirmed', 'missed'].includes(slot.status))
  const dateChanged =
    form?.kind === 'deliver' && Boolean(slotDate && formDate && formDate.slice(0, 10) !== slotDate)
  const noteRequired = Boolean(
    form &&
    (form.kind === 'rectify' ||
      replanning ||
      dateChanged ||
      !['propose', 'counter', 'deliver', 'rectify'].includes(form.kind)),
  )
  const noteLabel =
    form?.kind === 'propose'
      ? replanning
        ? 'Motif de la replanification'
        : 'Message au client (facultatif)'
      : form?.kind === 'counter'
        ? 'Message au client (facultatif)'
        : form?.kind === 'deliver'
          ? dateChanged
            ? 'Motif du changement de date'
            : 'Note sur la remise (facultative)'
          : form?.kind === 'rectify'
            ? 'Motif de la rectification'
            : 'Description, preuve ou justification'
  const buttons = (label: string, kind: FormKind, index?: number) => (
    <Button variant="secondary" onClick={() => open(kind, index)}>
      {label}
    </Button>
  )
  const versions = [
    ...new Set(state.history.filter((e) => e.label.includes('dossier publié')).map((e) => e.version)),
  ]
  return (
    <div className="flex flex-col gap-5">
      {error && <Alert>{error}</Alert>}
      <SettingsSection padded title="Réception et remise">
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Réserves à traiter', state.reserves.filter((r) => r.status === 'open').length],
            ['À contrôler', state.reserves.filter((r) => r.status === 'corrected').length],
            ['Vérifiées', state.reserves.filter((r) => r.status === 'verified').length],
            ['Version du dossier', state.version || 'En préparation'],
          ].map(([label, value]) => (
            <div className="bg-fill rounded-lg p-3" key={label}>
              <p className="text-footnote text-label-2">{label}</p>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <p>
          Responsable des contrôles — {project.engineer.first_name} {project.engineer.last_name}
        </p>
        <p>Fin réelle des travaux — {formatDate(project.actual_end_date)}</p>
        {project.closed_at ? (
          <p>
            Projet clôturé le {formatDateTime(project.closed_at)}. Le PV et son historique sont conservés.
          </p>
        ) : (
          <p>
            {!finished
              ? 'Terminez et validez les travaux pour commencer les contrôles.'
              : state.pdf_error
                ? 'Le dossier est accepté. Relancez la génération du PV pour clôturer.'
                : !state.prepared_at
                  ? 'Vérifiez les réserves, les contrôles et le bilan puis publiez le dossier.'
                  : !state.delivery
                    ? 'Organisez le rendez-vous et enregistrez la remise réelle.'
                    : !state.acknowledged_at
                      ? 'Le client doit confirmer les éléments reçus.'
                      : 'Le client peut accepter cette version du dossier.'}
          </p>
        )}
        {project.work_blockers?.length ? (
          <ul>
            {project.work_blockers.map((reason) => {
              const blocked = project.tasks.filter((task) => reason.startsWith(task.name + ' —'))
              return (
                <li key={reason}>
                  {blocked.length
                    ? blocked.map((task) => (
                        <Link
                          key={task.id}
                          className="text-accent underline"
                          to={`/projets/${project.id}/planning?task=${task.id}`}
                        >
                          {reason}
                        </Link>
                      ))
                    : reason}
                </li>
              )
            })}
          </ul>
        ) : null}
        <Link className="text-accent underline" to={'/projets/' + project.id + '/planning'}>
          Voir les travaux et leurs contrôles
        </Link>
        {state.dispute && <Alert tone="warning">Dossier contesté — {state.dispute}</Alert>}
      </SettingsSection>
      <SettingsSection padded title="Contrôles, réserves et documents">
        <div className="flex flex-col gap-3">
          {state.reserves.map((reserve, index) => (
            <article key={index} className="border-separator rounded-lg border p-3">
              <p className="font-semibold">
                {reserve.place} — {reserve.note}
              </p>
              <p>
                {
                  { open: 'Ouverte', corrected: 'Corrigée, contrôle attendu', verified: 'Vérifiée' }[
                    reserve.status as 'open'
                  ]
                }{' '}
                · {reserve.responsible} · {formatDate(reserve.due)}
              </p>
              {reserve.correction && <p>Correction — {reserve.correction}</p>}
              {reserve.verification && <p>Vérification — {reserve.verification}</p>}
              {state.manage && finished && (
                <div className="flex flex-wrap gap-2">
                  {reserve.status === 'open' && buttons('Signaler la correction', 'correct', index)}
                  {reserve.status === 'corrected' && buttons('Valider la correction', 'verify', index)}
                  {reserve.status !== 'open' && buttons('Rouvrir la réserve', 'reopen', index)}
                </div>
              )}
            </article>
          ))}
          {state.reserves.length === 0 && <p>Aucune réserve enregistrée.</p>}
          <p>Dossier version {state.version || 'à préparer'}</p>
          {state.controls && <p>{state.controls}</p>}
          {state.document && <p>{state.document}</p>}
          <div className="flex flex-wrap gap-2">
            {state.manage && finished && buttons('Ajouter une réserve', 'reserve')}
            {state.manage && finished && buttons('Vérifier et publier le dossier', 'prepare')}
            {state.version > 0 && (
              <Button variant="secondary" onClick={() => void download()}>
                {project.closed_at ? 'Télécharger le PV final' : 'Consulter le PV préparatoire'}
              </Button>
            )}
            {state.has_annex && (
              <Button variant="secondary" onClick={() => void download('annex')}>
                Télécharger l’annexe
              </Button>
            )}
            {versions
              .filter((version) => version !== state.version)
              .map((version) => (
                <Button key={version} variant="secondary" onClick={() => void download('draft', version)}>
                  Dossier version {version}
                </Button>
              ))}
            <Link to={'/projets/' + project.id + '/documents'} className="text-accent underline">
              Devis et planning
            </Link>
          </div>
        </div>
      </SettingsSection>
      <SettingsSection padded title="Rendez-vous et remise effective">
        <div className="flex flex-col gap-3">
          <p>Heures du chantier à Madagascar (UTC+3).</p>
          {slot ? (
            <>
              <p>
                Rendez-vous — {formatDateTime(slot.at)} · {slot.place} · {slot.minutes} minutes ·{' '}
                {APPOINTMENT_STATUSES[slot.status] ?? slot.status}
              </p>
              {slot.note && <p>Message — {slot.note}</p>}
            </>
          ) : (
            <p>Aucun rendez-vous proposé.</p>
          )}
          {state.delivery && (
            <>
              <p>
                Remise réelle — {formatDateTime(state.delivery.at)} · {state.delivery.place} ·{' '}
                {state.delivery.recipient}
              </p>
              <p>
                {state.delivery.keys
                  ? String(state.delivery.keys) + ' clés remises'
                  : state.delivery.no_keys_reason}
              </p>
              <p>{state.delivery.equipment}</p>
              {state.delivery.note && <p>Note sur la remise — {state.delivery.note}</p>}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {finished && !state.delivery && (
              <>
                {state.manage && state.prepared_at && buttons('Proposer ou replanifier', 'propose')}
                {slot && ['confirmed', 'proposed', 'counter'].includes(slot.status) && (
                  <>
                    {((state.owner && slot.status === 'proposed') ||
                      (state.manage && slot.status === 'counter')) && (
                      <Button onClick={() => choose('confirm')}>Confirmer le rendez-vous</Button>
                    )}
                    {state.owner &&
                      slot.status !== 'counter' &&
                      buttons('Proposer une autre date', 'counter')}
                    {state.manage && buttons('Annuler le rendez-vous', 'cancel')}
                    {state.manage && slot.status === 'confirmed' && (
                      <>
                        {buttons('Enregistrer la remise effective', 'deliver')}
                        {buttons('Signaler une absence', 'missed')}
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {state.manage && finished && state.delivery && buttons('Rectifier la remise', 'rectify')}
            {state.owner && finished && state.delivery && (
              <>
                {!state.acknowledged_at && (
                  <Button onClick={() => choose('acknowledge')}>Confirmer les éléments reçus</Button>
                )}
                {buttons('Signaler un défaut', 'defect')}
                {buttons('Contester une pièce', 'dispute')}
                {state.acknowledged_at && state.prepared_at && !state.accepted_at && (
                  <Button onClick={() => choose('accept')}>
                    Accepter le dossier version {state.version}
                  </Button>
                )}
              </>
            )}
            {state.manage && state.pdf_error && (
              <Button onClick={() => choose('retry')}>Relancer la génération</Button>
            )}
            {state.owner && project.closed_at && buttons('Déposer une réclamation', 'claim')}
            {state.manage && project.closed_at && (
              <Button variant="secondary" onClick={() => choose('resend')}>
                Renvoyer la notification de clôture
              </Button>
            )}
          </div>
          {state.acknowledged_at && (
            <p>Remise confirmée par le client le {formatDateTime(state.acknowledged_at)}.</p>
          )}
          {state.accepted_at && <p>Dossier accepté le {formatDateTime(state.accepted_at)}.</p>}
        </div>
      </SettingsSection>
      {form && (
        <SettingsSection padded title="Compléter la réception">
          <form
            key={form.kind + String(form.index)}
            onSubmit={(e) => void submit(e)}
            className="bg-fill/40 grid gap-4 rounded-xl p-4"
          >
            {form.kind === 'prepare' && (
              <>
                <Textarea
                  label="Contrôles techniques effectués"
                  name="controls"
                  required
                  defaultValue={state.controls}
                  maxLength={1000}
                />
                <label>
                  <input type="checkbox" name="balance_checked" required /> J’ai vérifié le bilan final.
                </label>
                <Textarea
                  label="Pièces et informations du dossier"
                  name="document"
                  required
                  defaultValue={state.document}
                  maxLength={1000}
                />
                <Input
                  type="file"
                  label="Annexe PDF de cette version, facultative"
                  accept="application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </>
            )}
            {['reserve', 'defect', 'propose', 'deliver', 'rectify'].includes(form.kind) && (
              <Input
                label="Emplacement ou lieu"
                name="place"
                defaultValue={state.address}
                required
                maxLength={1000}
              />
            )}
            {form.kind === 'reserve' && (
              <>
                <Input label="Responsable de la correction" name="responsible" required />
                <Input label="Échéance" name="due" type="date" required />
              </>
            )}
            {['propose', 'counter', 'deliver', 'rectify'].includes(form.kind) && (
              <Input
                label={
                  ['deliver', 'rectify'].includes(form.kind)
                    ? 'Date et heure réelles'
                    : 'Date et heure proposées'
                }
                name="at"
                type="datetime-local"
                step={1}
                value={formDate}
                onChange={(event) => setFormDate(event.target.value)}
                required
              />
            )}
            {form.kind === 'propose' && (
              <>
                <Input
                  label="Durée en minutes"
                  name="minutes"
                  type="number"
                  min={1}
                  max={1440}
                  defaultValue={60}
                  required
                />
                <Textarea label="Note interne, invisible au client" name="private_note" maxLength={1000} />
              </>
            )}
            {['deliver', 'rectify'].includes(form.kind) && (
              <>
                <Input label="Client ou représentant présent" name="recipient" required />
                <label>
                  <input type="checkbox" checked={noKeys} onChange={(e) => setNoKeys(e.target.checked)} />{' '}
                  Aucune clé physique applicable
                </label>
                {noKeys ? (
                  <Input
                    key="no_keys_reason"
                    label="Justification de l’absence de clés"
                    name="no_keys_reason"
                    required
                    maxLength={1000}
                    onInput={(event) => {
                      const input = event.currentTarget
                      input.setCustomValidity(
                        /\p{L}/u.test(input.value)
                          ? ''
                          : 'La justification doit contenir au moins une lettre.',
                      )
                    }}
                  />
                ) : (
                  <Input
                    label="Nombre de clés remises"
                    name="keys"
                    type="number"
                    min={1}
                    max={999}
                    required
                  />
                )}
                <label>
                  <input type="checkbox" name="visited" required /> Visite finale effectuée
                </label>
                <label>
                  <input type="checkbox" name="documents" required /> Documents nécessaires remis
                </label>
                <Textarea
                  label="Équipements remis ou justification de leur absence"
                  name="equipment"
                  required
                  maxLength={1000}
                />
              </>
            )}
            {form.kind !== 'prepare' && (
              <Textarea
                label={noteLabel}
                name="note"
                required={noteRequired}
                maxLength={1000}
                onInput={(event) => {
                  const input = event.currentTarget
                  input.setCustomValidity(
                    /\p{Cf}/u.test(input.value) || (noteRequired && !input.value.trim())
                      ? 'Saisissez un texte visible sans caractères de formatage invisibles.'
                      : '',
                  )
                }}
              />
            )}
            <div className="flex gap-2">
              <Button type="submit" loading={action.isPending}>
                Enregistrer
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setForm(null)
                  setNoKeys(false)
                }}
              >
                Annuler
              </Button>
            </div>
          </form>
        </SettingsSection>
      )}
      <SettingsSection padded title="Clôture">
        <ul className="grid gap-2 sm:grid-cols-2">
          {[
            ['Fin des travaux', project.actual_end_date],
            ['Validation technique', state.prepared_at],
            ['Réserves vérifiées', state.reserves.every((r) => r.status === 'verified')],
            ['Remise enregistrée', state.delivery?.at],
            ['Confirmation du client', state.acknowledged_at],
            ['Dossier accepté', state.accepted_at],
            ['PV définitif et clôture', project.closed_at],
          ].map(([label, done]) => (
            <li key={String(label)} className="border-separator border-b py-2">
              {label} ·{' '}
              <strong className={done ? 'text-accent' : 'text-label-2'}>
                {done ? 'Validé' : 'En attente'}
              </strong>
            </li>
          ))}
        </ul>
      </SettingsSection>
      <SettingsSection padded title="Historique de la réception">
        <ol>
          {state.history.map((event) => {
            const changes = eventChanges(event.details)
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
              <li key={event.revision} className="border-separator border-b py-3">
                <p>
                  {event.label} · version {event.version} · {event.actor} · {formatDateTime(event.at)}
                </p>
                {details.map(([key, value]) => (
                  <p key={key}>
                    {DETAIL_LABELS[key]} —{' '}
                    {key === 'index' ? String(Number(value) + 1) : handoverValue(key, value)}
                    {key === 'private_note' ? ' (interne)' : ''}
                  </p>
                ))}
                {changes.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1">
                    <p className="font-medium">Modifications enregistrées</p>
                    {changes.map((change, index) => (
                      <p key={`${change.field}-${index}`}>
                        {changeFieldLabel(change.field)} — Ancienne valeur :{' '}
                        {handoverValue(change.field, change.before)} · Nouvelle valeur :{' '}
                        {handoverValue(change.field, change.after)}
                      </p>
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </SettingsSection>
      <ConfirmDialog
        open={decision !== null}
        title={
          decision === 'accept'
            ? 'Accepter cette version du dossier ?'
            : decision === 'acknowledge'
              ? 'Confirmer la remise réelle ?'
              : decision === 'retry'
                ? 'Relancer la génération du PV ?'
                : decision === 'resend'
                  ? 'Renvoyer la notification au client ?'
                  : 'Confirmer ce rendez-vous ?'
        }
        description={
          decision === 'accept'
            ? 'L’accord porte sur la version affichée. Le projet sera clôturé lorsque le PV final sera disponible.'
            : 'Vérifiez les informations avant de confirmer.'
        }
        confirmLabel="Confirmer"
        onClose={() => setDecision(null)}
        onConfirm={async () => {
          if ((decision === 'accept' || decision === 'acknowledge') && !agreed) {
            setError('Cochez la confirmation après vérification.')
            return
          }
          try {
            if (decision === 'accept') await accept.mutateAsync(undefined)
            else if (decision === 'retry') await retry.mutateAsync(undefined)
            else await action.mutateAsync({ action: decision })
            setDecision(null)
            setError(null)
            notify('Décision enregistrée.')
          } catch (e) {
            setError(errorMessage(e))
          }
        }}
      >
        {error && <Alert>{error}</Alert>}
        {(decision === 'accept' || decision === 'acknowledge') && (
          <label>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            {decision === 'accept'
              ? 'J’accepte le dossier version ' + String(state.version)
              : state.delivery?.keys
                ? 'Je confirme avoir reçu les clés et les éléments indiqués'
                : 'Je confirme avoir reçu les éléments indiqués'}
          </label>
        )}
        {decision === 'accept' && (
          <Textarea
            label="Observation facultative"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
        )}
      </ConfirmDialog>
    </div>
  )
}
