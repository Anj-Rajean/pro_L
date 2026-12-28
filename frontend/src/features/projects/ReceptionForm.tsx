import { useState, type SubmitEvent } from 'react'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { toLocalInput } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import type { Handover } from './handoverTypes'

export type FormKind =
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

const FORMS: Record<FormKind, { title: string; note: string; submit: string }> = {
  prepare: { title: 'Dossier de réception', note: '', submit: 'Publier' },
  reserve: { title: 'Nouvelle réserve', note: 'Ce qu’il faut corriger', submit: 'Ajouter' },
  propose: { title: 'Rendez-vous sur place', note: 'Message au client', submit: 'Proposer' },
  counter: { title: 'Une autre date', note: 'Message à l’ingénieur', submit: 'Proposer' },
  deliver: { title: 'Remise de la maison', note: 'Remarque', submit: 'Enregistrer' },
  rectify: { title: 'Rectifier la remise', note: 'Motif de la rectification', submit: 'Enregistrer' },
  dispute: { title: 'Contester le dossier', note: 'Ce qui ne convient pas', submit: 'Envoyer' },
  defect: { title: 'Signaler un défaut', note: 'Le défaut constaté', submit: 'Envoyer' },
  claim: { title: 'Réclamation', note: 'Votre réclamation', submit: 'Envoyer' },
  cancel: { title: 'Annuler le rendez-vous', note: 'Motif', submit: 'Annuler le rendez-vous' },
  missed: { title: 'Rendez-vous manqué', note: 'Ce qui s’est passé', submit: 'Enregistrer' },
  correct: { title: 'Réserve corrigée', note: 'Ce qui a été fait', submit: 'Enregistrer' },
  verify: { title: 'Valider la correction', note: 'Ce que vous avez vérifié', submit: 'Valider' },
  reopen: { title: 'Rouvrir la réserve', note: 'Ce qui reste à faire', submit: 'Rouvrir' },
}

const now = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 19)

/** Une seule saisie à la fois. Ce que le dossier contient déjà est prérempli. */
export function ReceptionForm({
  kind,
  index,
  state,
  client,
  onSave,
  onClose,
}: {
  kind: FormKind
  index?: number
  state: Handover
  client: string
  onSave: (body: Record<string, unknown>) => Promise<unknown>
  onClose: () => void
}) {
  const { appointment: slot, delivery } = state
  const text = FORMS[kind]
  const handing = kind === 'deliver' || kind === 'rectify'
  const previous = kind === 'rectify' ? delivery : undefined
  const [at, setAt] = useState(previous ? toLocalInput(previous.at) : kind === 'deliver' ? now() : '')
  const [noKeys, setNoKeys] = useState(!!previous?.no_keys_reason)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const replanning = kind === 'propose' && !!slot && ['confirmed', 'missed'].includes(slot.status)
  const dateChanged =
    kind === 'deliver' && !!slot && !!at && at.slice(0, 10) !== toLocalInput(slot.at).slice(0, 10)
  const noteRequired = replanning || dateChanged || !['propose', 'counter', 'deliver'].includes(kind)
  const noteLabel = replanning
    ? 'Motif du changement'
    : dateChanged
      ? 'Motif du changement de date'
      : noteRequired
        ? text.note
        : `${text.note} (facultatif)`

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const body: Record<string, unknown> = { action: kind, ...(index === undefined ? {} : { index }) }
    new FormData(event.currentTarget).forEach((value, key) => {
      if (typeof value === 'string' && value.trim()) body[key] = value.trim()
    })
    for (const key of ['minutes', 'keys']) if (key in body) body[key] = Number(body[key])
    for (const key of ['balance_checked', 'visited', 'documents']) if (key in body) body[key] = true
    if (typeof body.at === 'string') body.at = new Date(body.at + '+03:00').toISOString()
    setSaving(true)
    try {
      if (file) {
        if (file.size > 3 * 1024 * 1024) throw new Error('Le PDF doit faire moins de 3 Mo.')
        let binary = ''
        for (const byte of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(byte)
        body.annex = btoa(binary)
      }
      await onSave(body)
      onClose()
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={text.title}
      footer={
        <>
          <Button variant="plain" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="reception-form" loading={saving}>
            {text.submit}
          </Button>
        </>
      }
    >
      <form id="reception-form" onSubmit={(e) => void submit(e)} className="grid gap-5">
        {error && <Alert>{error}</Alert>}
        {kind === 'prepare' && (
          <>
            <Textarea
              label="Contrôles effectués"
              name="controls"
              required
              rows={3}
              defaultValue={state.controls}
              maxLength={1000}
            />
            <Textarea
              label="Pièces remises au client"
              name="document"
              required
              rows={3}
              defaultValue={state.document}
              maxLength={1000}
            />
            <Input
              type="file"
              label="Annexe PDF (facultative)"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Checkbox name="balance_checked" required label="J’ai vérifié le bilan final" />
          </>
        )}
        {(kind === 'propose' || kind === 'counter' || handing) && (
          <Input
            label="Date et heure"
            hint="Heure de Madagascar"
            name="at"
            type="datetime-local"
            step={1}
            value={at}
            onChange={(event) => setAt(event.target.value)}
            required
          />
        )}
        {(['reserve', 'defect', 'propose'].includes(kind) || handing) && (
          <Input
            label={kind === 'reserve' || kind === 'defect' ? 'Emplacement' : 'Lieu'}
            name="place"
            defaultValue={
              kind === 'reserve' || kind === 'defect'
                ? undefined
                : (previous?.place ?? slot?.place ?? state.address)
            }
            required
            maxLength={1000}
          />
        )}
        {kind === 'reserve' && (
          <>
            <Input label="Qui corrige" name="responsible" required />
            <Input label="Pour le" name="due" type="date" required />
          </>
        )}
        {kind === 'propose' && (
          <Input
            label="Durée en minutes"
            name="minutes"
            type="number"
            min={1}
            max={1440}
            defaultValue={slot?.minutes ?? 60}
            required
          />
        )}
        {handing && (
          <>
            <Input
              label="Personne présente"
              name="recipient"
              defaultValue={previous?.recipient ?? client}
              required
            />
            {noKeys ? (
              <Input
                key="no_keys_reason"
                label="Pourquoi il n’y a pas de clés"
                name="no_keys_reason"
                defaultValue={previous?.no_keys_reason}
                required
                maxLength={1000}
                onInput={(event) => {
                  const input = event.currentTarget
                  input.setCustomValidity(
                    /\p{L}/u.test(input.value) ? '' : 'La justification doit contenir au moins une lettre.',
                  )
                }}
              />
            ) : (
              <Input
                key="keys"
                label="Nombre de clés"
                name="keys"
                type="number"
                min={1}
                max={999}
                defaultValue={previous?.keys}
                required
              />
            )}
            <Checkbox label="Pas de clés" checked={noKeys} onChange={(e) => setNoKeys(e.target.checked)} />
            <Textarea
              label="Équipements remis"
              hint="S’il n’y en a pas, dites pourquoi."
              name="equipment"
              required
              rows={2}
              defaultValue={previous?.equipment}
              maxLength={1000}
            />
            <Checkbox name="visited" required label="Visite finale effectuée" />
            <Checkbox name="documents" required label="Documents remis" />
          </>
        )}
        {kind !== 'prepare' && (
          <Textarea
            label={noteLabel}
            name="note"
            rows={3}
            required={noteRequired}
            maxLength={1000}
            onInput={(event) => {
              const input = event.currentTarget
              input.setCustomValidity(
                /\p{Cf}/u.test(input.value) || (noteRequired && !input.value.trim())
                  ? 'Écrivez un texte lisible, sans caractère invisible.'
                  : '',
              )
            }}
          />
        )}
        {kind === 'propose' && (
          <Textarea
            label="Note interne (facultative)"
            hint="Le client ne la voit pas."
            name="private_note"
            rows={2}
            maxLength={1000}
          />
        )}
      </form>
    </Dialog>
  )
}
