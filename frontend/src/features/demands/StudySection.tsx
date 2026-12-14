import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input, Textarea } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate, formatDateTime } from '@/lib/format'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { keys, useApiMutation } from '../business/queries'
import type { DemandDetail, Study } from '../business/types'

const text = (max: number) => z.string().trim().max(max, `${max} caractères au maximum.`)

const studySchema = z.object({
  soil_type: text(120),
  site_access: text(255),
  observations: text(8000),
  constraints: text(8000),
  recommendations: text(8000),
})
type StudyForm = z.infer<typeof studySchema>
const FIELDS = ['soil_type', 'site_access', 'observations', 'constraints', 'recommendations'] as const

function toForm(study: Study | null): StudyForm {
  return {
    soil_type: study?.soil_type ?? '',
    site_access: study?.site_access ?? '',
    observations: study?.observations ?? '',
    constraints: study?.constraints ?? '',
    recommendations: study?.recommendations ?? '',
  }
}

const nullable = (values: StudyForm) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim() === '' ? null : v.trim()]))

function StudyView({ study }: { study: Study }) {
  const rows: [string, string | null][] = [
    ['Date de visite', study.visit_date ? formatDate(study.visit_date) : null],
    ['Type de sol', study.soil_type],
    ['Accès au chantier', study.site_access],
    ['Observations', study.observations],
    ['Contraintes', study.constraints],
    ['Recommandations', study.recommendations],
  ]
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {rows
        .filter(([, v]) => v)
        .map(([label, value]) => (
          <div key={label}>
            <dt className="text-footnote text-label-2">{label}</dt>
            <dd className="text-body whitespace-pre-line">{value}</dd>
          </div>
        ))}
    </dl>
  )
}

/** Étude technique (RG06) : brouillon de l'ingénieur responsable, puis validation de la faisabilité. */
export function StudySection({ demand, editable }: { demand: DemandDetail; editable: boolean }) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const [verdict, setVerdict] = useState<boolean | null>(null)
  const { register, handleSubmit, setError, formState, reset } = useForm<StudyForm>({
    resolver: zodResolver(studySchema),
    defaultValues: toForm(demand.study),
  })
  const save = useApiMutation<DemandDetail, Record<string, unknown>>(
    (body) => ({ path: `/demands/${demand.id}/study`, method: 'PUT', body }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists] },
  )
  const validate = useApiMutation<DemandDetail, boolean>(
    (feasible) => ({ path: `/demands/${demand.id}/study/validate`, method: 'POST', body: { feasible } }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists] },
  )
  const study = demand.study

  const onSave = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      const saved = await save.mutateAsync(nullable(values))
      reset(toForm(saved.study))
      notify('Étude enregistrée.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, FIELDS))
    }
  })

  if (!editable) {
    if (!study)
      return (
        <SettingsSection padded title="Étude technique">
          <p className="text-body text-label-2">
            {demand.status === 'etude'
              ? 'L’étude est en cours. Ses conclusions s’afficheront ici dès que l’ingénieur les aura validées.'
              : 'L’étude technique n’a pas encore commencé.'}
          </p>
        </SettingsSection>
      )
    return (
      <SettingsSection padded title="Étude technique">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {study.status === 'validee' ? (
              <Badge tone={study.feasible ? 'success' : 'danger'}>
                {study.feasible ? 'Projet faisable' : 'Projet non faisable'}
              </Badge>
            ) : (
              <Badge>Brouillon</Badge>
            )}
            {study.validated_at ? (
              <span className="text-footnote text-label-2">
                Validée le {formatDateTime(study.validated_at)}
              </span>
            ) : null}
          </div>
          <StudyView study={study} />
        </div>
      </SettingsSection>
    )
  }

  return (
    <SettingsSection
      padded
      title="Étude technique"
      description="La date provient du rendez-vous. Le type de sol et les observations enregistrés marquent la visite comme terminée ; vous pouvez ensuite valider l’étude."
    >
      <form onSubmit={(e) => void onSave(e)} noValidate className="flex flex-col gap-5">
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-5 sm:grid-cols-3">
          <div>
            <p className="text-footnote text-label-2">Visite du terrain</p>
            <p className="text-body font-semibold">
              {demand.visit_planned_at
                ? formatDateTime(demand.visit_planned_at)
                : study?.visit_date
                  ? formatDate(study.visit_date)
                  : 'Visite effectuée'}
            </p>
          </div>
          <Input label="Type de sol" error={formState.errors.soil_type?.message} {...register('soil_type')} />
          <Input
            label="Accès au chantier"
            error={formState.errors.site_access?.message}
            {...register('site_access')}
          />
        </div>
        <Textarea
          label="Observations"
          rows={4}
          error={formState.errors.observations?.message}
          {...register('observations')}
        />
        <Textarea
          label="Contraintes"
          rows={3}
          error={formState.errors.constraints?.message}
          {...register('constraints')}
        />
        <Textarea
          label="Recommandations"
          rows={3}
          error={formState.errors.recommendations?.message}
          {...register('recommendations')}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="secondary" loading={save.isPending}>
            Enregistrer le brouillon
          </Button>
          <Button type="button" disabled={!study || formState.isDirty} onClick={() => setVerdict(true)}>
            Valider : faisable
          </Button>
          <Button
            type="button"
            variant="destructive-plain"
            disabled={!study || formState.isDirty}
            onClick={() => setVerdict(false)}
          >
            Valider : non faisable
          </Button>
        </div>
        {formState.isDirty ? (
          <p className="text-footnote text-label-2">
            Enregistrez vos modifications avant de valider l’étude.
          </p>
        ) : null}
      </form>
      <ConfirmDialog
        open={verdict !== null}
        title={verdict ? 'Déclarer le projet faisable ?' : 'Déclarer le projet non faisable ?'}
        description={
          verdict
            ? 'L’étude ne sera plus modifiable et vous pourrez établir le devis.'
            : 'L’étude ne sera plus modifiable et aucun devis ne pourra être établi.'
        }
        confirmLabel="Valider l’étude"
        destructive={verdict === false}
        onClose={() => setVerdict(null)}
        onConfirm={async () => {
          try {
            await validate.mutateAsync(verdict === true)
            notify('Étude validée. Le client est informé.')
            setVerdict(null)
          } catch (error) {
            setVerdict(null)
            setGeneral(errorMessage(error))
          }
        }}
      />
    </SettingsSection>
  )
}
