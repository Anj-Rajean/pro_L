import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Textarea } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { apiBlob } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { saveBlob } from '@/lib/download'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { APPOINTMENT_STATUSES } from './handoverLabels'
import type { Handover } from './handoverTypes'
import { ReceptionForm, type FormKind } from './ReceptionForm'
import { ReceptionHistory } from './ReceptionHistory'
import { useProjectAction } from './useProjectAction'
import { useProjectContext } from './useProjectContext'

type Decision = 'confirm' | 'acknowledge' | 'accept' | 'retry' | 'resend'
type Step = { title: string; text?: ReactNode; action?: { label: string; run: () => void } }

const DECISIONS: Record<Decision, { title: string; description: string; confirm: string }> = {
  confirm: {
    title: 'Confirmer ce rendez-vous ?',
    description: 'L’autre partie sera prévenue.',
    confirm: 'Confirmer',
  },
  acknowledge: {
    title: 'Avez-vous tout reçu ?',
    description: 'Vérifiez les clés, les équipements et les documents.',
    confirm: 'Confirmer',
  },
  accept: {
    title: 'Accepter le dossier ?',
    description: 'Le projet sera clôturé et le procès-verbal deviendra définitif.',
    confirm: 'Confirmer',
  },
  retry: {
    title: 'Générer le procès-verbal ?',
    description: 'Le projet sera clôturé dès qu’il sera prêt.',
    confirm: 'Confirmer',
  },
  resend: {
    title: 'Prévenir de nouveau le client ?',
    description: 'Il recevra encore le message de clôture.',
    confirm: 'Confirmer',
  },
}

const RESERVE_STATUS: Record<string, string> = {
  open: 'À corriger',
  corrected: 'À vérifier',
  verified: 'Levée',
}

/** Bouton discret, aligné sur le texte de sa ligne. */
function Quiet({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-accent text-footnote min-h-10 font-medium hover:underline max-md:min-h-11"
    >
      {children}
    </button>
  )
}

function Row({
  label,
  done,
  children,
  actions,
}: {
  label: string
  done: boolean
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <li className="border-separator grid gap-x-8 gap-y-1 border-t py-5 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <h3 className={cn('text-body font-semibold', !done && 'text-label-2 font-normal')}>{label}</h3>
      <div className="text-body min-w-0 wrap-anywhere">
        <div className={cn('grid gap-1', !done && 'text-label-2')}>{children}</div>
        <div className="mt-1 -mb-2 flex flex-wrap gap-x-5 empty:hidden">{actions}</div>
      </div>
    </li>
  )
}

/** Une phrase dit quoi faire, un bouton le fait ; en dessous, les étapes dans l'ordre du chantier. */
export function ReceptionPage() {
  const project = useProjectContext()
  const { user } = useAuth()
  const { notify } = useToast()
  const state: Handover = project.handover ?? {
    revision: 0,
    version: 0,
    reserves: [],
    history: [],
    manage: project.engineer.id === user?.id,
    owner: project.client.id === user?.id,
  }
  const [form, setForm] = useState<{ kind: FormKind; index?: number } | null>(null)
  const [decision, setDecision] = useState<Decision | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [note, setNote] = useState('')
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
    setError(null)
    setForm({ kind, index })
  }
  const choose = (value: Decision) => {
    setError(null)
    setDecision(value)
    setAgreed(false)
    setNote('')
  }

  const { manage, owner, appointment: slot, delivery } = state
  const finished = ['termine', 'receptionne'].includes(project.status)
  const editable = manage && finished
  const active = !!slot && ['confirmed', 'proposed', 'counter'].includes(slot.status)
  const pending = state.reserves.filter((r) => r.status !== 'verified').length
  const blockers = project.work_blockers ?? []

  const next = ((): Step => {
    if (project.closed_at)
      return {
        title: 'Projet clôturé',
        text: `Projet clôturé le ${formatDateTime(project.closed_at)}.`,
        action: { label: 'Télécharger le PV final', run: () => void download() },
      }
    if (!finished)
      return {
        title: 'Les travaux ne sont pas finis',
        text: blockers.length ? 'Il reste à terminer ou à vérifier :' : 'La réception commence juste après.',
      }
    if (state.pdf_error)
      return {
        title: 'Le procès-verbal n’est pas prêt',
        text: 'Le client a accepté le dossier. Il ne manque que ce document.',
        action: manage ? { label: 'Relancer la génération', run: () => choose('retry') } : undefined,
      }
    if (owner && delivery && !state.acknowledged_at)
      return {
        title: 'Avez-vous tout reçu ?',
        text: 'Comparez avec la liste de la remise, plus bas.',
        action: { label: 'Confirmer les éléments reçus', run: () => choose('acknowledge') },
      }
    if (pending)
      return {
        title: pending > 1 ? `${pending} réserves à lever` : 'Une réserve à lever',
        text: manage
          ? 'Corrigez, vérifiez, puis publiez le dossier.'
          : 'L’ingénieur publiera ensuite le dossier.',
      }
    if (!state.prepared_at)
      return {
        title: state.version ? 'Le dossier est à publier de nouveau' : 'Le dossier est à publier',
        text: manage
          ? 'Notez vos contrôles et les pièces remises.'
          : 'L’ingénieur termine ses contrôles. Vous serez prévenu.',
        action: manage ? { label: 'Publier le dossier', run: () => open('prepare') } : undefined,
      }
    if (!delivery) {
      if (!slot || !active)
        return {
          title: 'Le rendez-vous est à fixer',
          text: manage ? 'Choisissez une date pour remettre la maison.' : 'L’ingénieur proposera une date.',
          action: manage ? { label: 'Proposer un rendez-vous', run: () => open('propose') } : undefined,
        }
      if (slot.status === 'confirmed')
        return {
          title: 'Rendez-vous confirmé',
          text: `${formatDateTime(slot.at)}, ${slot.place}`,
          action: manage ? { label: 'Enregistrer la remise', run: () => open('deliver') } : undefined,
        }
      const mine = slot.status === 'proposed' ? owner : manage
      return {
        title: mine
          ? 'Cette date vous convient ?'
          : slot.status === 'proposed'
            ? 'Le client doit répondre au rendez-vous'
            : 'L’ingénieur doit répondre à la nouvelle date',
        text: `${formatDateTime(slot.at)}, ${slot.place}`,
        action: mine ? { label: 'Confirmer le rendez-vous', run: () => choose('confirm') } : undefined,
      }
    }
    if (!state.acknowledged_at)
      return { title: 'Le client doit confirmer', text: 'Il vérifie ce qu’il a reçu.' }
    if (!state.accepted_at)
      return owner
        ? {
            title: 'Il reste votre accord',
            text: 'Relisez le dossier avant d’accepter.',
            action: {
              label: 'Accepter le dossier version ' + String(state.version),
              run: () => choose('accept'),
            },
          }
        : { title: 'Le client doit accepter le dossier', text: 'Le projet sera ensuite clôturé.' }
    return { title: 'Dossier accepté' }
  })()

  const texts = decision && DECISIONS[decision]
  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-10 py-4 sm:py-8">
      {error && !decision && <Alert>{error}</Alert>}
      <header>
        <h2 className="text-title2 font-semibold tracking-tight text-balance">{next.title}</h2>
        {next.text && <p className="text-body text-label-2 mt-2">{next.text}</p>}
        {!finished && blockers.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {blockers.map((reason) => {
              const task = project.tasks.find((t) => reason.startsWith(t.name + ' —'))
              const label = reason.replace(' — ', ', ')
              return (
                <li key={reason} className="text-body">
                  {task ? (
                    <Link
                      className="hover:text-accent underline underline-offset-4"
                      to={`/projets/${project.id}/planning?task=${task.id}`}
                    >
                      {label}
                    </Link>
                  ) : (
                    label
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {state.dispute && (
          <p className="text-body border-warning mt-4 border-l-2 pl-4">
            Dossier contesté par le client. {state.dispute}
          </p>
        )}
        {next.action && (
          <Button className="mt-6 max-sm:w-full" onClick={next.action.run}>
            {next.action.label}
          </Button>
        )}
      </header>

      <ol aria-label="Étapes de la réception">
        <Row label="Travaux" done={!!project.actual_end_date}>
          <p>
            {project.actual_end_date
              ? `Finis le ${formatDate(project.actual_end_date)}`
              : project.actual_start_date
                ? 'En cours'
                : 'Pas commencés'}
          </p>
        </Row>
        <Row
          label="Réserves"
          done={state.reserves.length > 0}
          actions={editable && <Quiet onClick={() => open('reserve')}>Ajouter une réserve</Quiet>}
        >
          {state.reserves.length === 0 ? (
            <p>Aucune</p>
          ) : (
            <ul className="grid gap-5">
              {state.reserves.map((reserve, index) => (
                <li key={index}>
                  <p>
                    {reserve.place} : {reserve.note}
                  </p>
                  <p className="text-footnote text-label-2">
                    <span className={cn(reserve.status !== 'verified' && 'text-label font-medium')}>
                      {RESERVE_STATUS[reserve.status] ?? reserve.status}
                    </span>
                    , {reserve.responsible}
                    {reserve.due && `, pour le ${formatDate(reserve.due)}`}
                  </p>
                  {reserve.correction && (
                    <p className="text-footnote text-label-2">Correction : {reserve.correction}</p>
                  )}
                  {reserve.verification && (
                    <p className="text-footnote text-label-2">Vérification : {reserve.verification}</p>
                  )}
                  {editable && (
                    <div className="flex flex-wrap gap-x-5">
                      {reserve.status === 'open' && (
                        <Quiet onClick={() => open('correct', index)}>Signaler la correction</Quiet>
                      )}
                      {reserve.status === 'corrected' && (
                        <Quiet onClick={() => open('verify', index)}>Valider la correction</Quiet>
                      )}
                      {reserve.status !== 'open' && (
                        <Quiet onClick={() => open('reopen', index)}>Rouvrir</Quiet>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Row>
        <Row
          label="Dossier"
          done={!!state.prepared_at}
          actions={
            <>
              {state.version > 0 && !project.closed_at && (
                <Quiet onClick={() => void download()}>Lire le dossier</Quiet>
              )}
              {state.has_annex && <Quiet onClick={() => void download('annex')}>Annexe</Quiet>}
              {editable && !!state.prepared_at && (
                <Quiet onClick={() => open('prepare')}>Publier une nouvelle version</Quiet>
              )}
              {owner && finished && delivery && (
                <Quiet onClick={() => open('dispute')}>Contester une pièce</Quiet>
              )}
            </>
          }
        >
          <p>
            {state.prepared_at
              ? `Version ${state.version}, publiée le ${formatDate(state.prepared_at)}`
              : 'À publier'}
          </p>
          {state.controls && <p className="text-label-2 whitespace-pre-line">{state.controls}</p>}
          {state.document && <p className="text-label-2 whitespace-pre-line">{state.document}</p>}
        </Row>
        <Row
          label="Rendez-vous"
          done={active || !!delivery}
          actions={
            finished &&
            !delivery && (
              <>
                {manage && state.prepared_at && active && (
                  <Quiet onClick={() => open('propose')}>Changer la date</Quiet>
                )}
                {/* Une réserve rouverte n'empêche ni la réponse au rendez-vous ni la remise. */}
                {(pending > 0 || !state.prepared_at) && (
                  <>
                    {((owner && slot?.status === 'proposed') || (manage && slot?.status === 'counter')) && (
                      <Quiet onClick={() => choose('confirm')}>Confirmer le rendez-vous</Quiet>
                    )}
                    {manage && slot?.status === 'confirmed' && (
                      <Quiet onClick={() => open('deliver')}>Enregistrer la remise</Quiet>
                    )}
                  </>
                )}
                {owner && active && slot.status !== 'counter' && (
                  <Quiet onClick={() => open('counter')}>Proposer une autre date</Quiet>
                )}
                {manage && slot?.status === 'confirmed' && (
                  <Quiet onClick={() => open('missed')}>Signaler une absence</Quiet>
                )}
                {manage && active && <Quiet onClick={() => open('cancel')}>Annuler le rendez-vous</Quiet>}
              </>
            )
          }
        >
          {slot ? (
            <>
              <p>
                {formatDateTime(slot.at)}, {slot.minutes} minutes
              </p>
              <p className="text-label-2">{slot.place}</p>
              {!delivery && (
                <p className="text-label-2">{APPOINTMENT_STATUSES[slot.status] ?? slot.status}</p>
              )}
              {slot.note && <p className="text-label-2">{slot.note}</p>}
            </>
          ) : (
            <p>À fixer</p>
          )}
        </Row>
        <Row
          label="Remise"
          done={!!delivery}
          actions={
            finished &&
            delivery && (
              <>
                {manage && <Quiet onClick={() => open('rectify')}>Rectifier la remise</Quiet>}
                {owner && <Quiet onClick={() => open('defect')}>Signaler un défaut</Quiet>}
              </>
            )
          }
        >
          {delivery ? (
            <>
              <p>
                {formatDateTime(delivery.at)}, à {delivery.recipient}
              </p>
              <p className="text-label-2">
                {delivery.keys
                  ? `${delivery.keys} ${delivery.keys > 1 ? 'clés remises' : 'clé remise'}`
                  : `Pas de clés : ${delivery.no_keys_reason ?? 'motif non précisé'}`}
              </p>
              <p className="text-label-2">Équipements : {delivery.equipment}</p>
              {delivery.note && <p className="text-label-2">{delivery.note}</p>}
              {state.acknowledged_at && (
                <p className="text-label-2">
                  Remise confirmée par le client le {formatDateTime(state.acknowledged_at)}
                </p>
              )}
            </>
          ) : (
            <p>À venir</p>
          )}
        </Row>
        <Row
          label="Accord du client"
          done={!!state.accepted_at}
          actions={
            project.closed_at && (
              <>
                {owner && <Quiet onClick={() => open('claim')}>Déposer une réclamation</Quiet>}
                {manage && (
                  <Quiet onClick={() => choose('resend')}>Renvoyer la notification de clôture</Quiet>
                )}
              </>
            )
          }
        >
          <p>{state.accepted_at ? `Donné le ${formatDateTime(state.accepted_at)}` : 'À venir'}</p>
          {project.reception_note && <p className="text-label-2">{project.reception_note}</p>}
        </Row>
      </ol>

      <div className="-mt-10">
        <ReceptionHistory state={state} onDownload={(version) => void download('draft', version)} />
      </div>

      {form && (
        <ReceptionForm
          key={form.kind + String(form.index)}
          kind={form.kind}
          index={form.index}
          state={state}
          client={`${project.client.first_name} ${project.client.last_name}`}
          onClose={() => setForm(null)}
          onSave={async (body) => {
            await action.mutateAsync(body)
            notify('Réception mise à jour.')
          }}
        />
      )}
      <ConfirmDialog
        open={decision !== null}
        title={texts?.title ?? ''}
        description={texts?.description ?? ''}
        confirmLabel={texts?.confirm ?? 'Confirmer'}
        onClose={() => setDecision(null)}
        onConfirm={async () => {
          if ((decision === 'accept' || decision === 'acknowledge') && !agreed) {
            setError('Cochez la case après avoir vérifié.')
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
        <div className="grid gap-4 empty:hidden">
          {error && <Alert>{error}</Alert>}
          {(decision === 'accept' || decision === 'acknowledge') && (
            <Checkbox
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              label={
                decision === 'accept'
                  ? 'J’accepte le dossier version ' + String(state.version)
                  : delivery?.keys
                    ? 'J’ai reçu les clés et les éléments indiqués'
                    : 'J’ai reçu les éléments indiqués'
              }
            />
          )}
          {decision === 'accept' && (
            <Textarea
              label="Remarque (facultative)"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          )}
        </div>
      </ConfirmDialog>
    </div>
  )
}
