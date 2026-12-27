import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { applyApiErrors } from '@/lib/forms'
import type { ProjectDetail } from '../business/types'
import { useProjectAction } from './useProjectAction'

const schema = z
  .object({
    name: z.string().trim().min(1, 'Ce champ est obligatoire.').max(120),
    start_date: z.string(),
    planned_end_date: z.string(),
    planning_action: z.enum(['', 'keep', 'shift']),
  })
  .refine(
    (v) =>
      v.planning_action === 'shift' ||
      !v.start_date ||
      !v.planned_end_date ||
      v.planned_end_date >= v.start_date,
    { path: ['planned_end_date'], error: 'La fin prévue précède le début.' },
  )
type Form = z.infer<typeof schema>
export function ProjectSettings({
  project,
  compact = false,
  onSaved,
}: {
  project: ProjectDetail
  compact?: boolean
  onSaved?: () => void
}) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, control, handleSubmit, setError, formState, reset } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: project.name,
      start_date: project.start_date ?? '',
      planned_end_date: project.planned_end_date ?? '',
      planning_action: '',
    },
  })
  const start = useWatch({ control, name: 'start_date' })
  const action = useWatch({ control, name: 'planning_action' })
  const changed = start !== (project.start_date ?? '')
  const dated = project.tasks.filter((t) => t.start_date || t.end_date).length
  const save = useProjectAction<Record<string, unknown>>(project.id, (body) => ({
    path: `/projects/${project.id}`,
    method: 'PUT',
    body,
  }))
  // Un planning entièrement daté fixe la fin prévisionnelle.
  const leaves = project.tasks.filter((t) => !t.archive_reason && !t.has_children)
  const computed = leaves.length > 0 && leaves.every((t) => t.end_date)
  const submit = handleSubmit(async (v) => {
    setGeneral(null)
    if (changed && dated > 0 && !v.planning_action) {
      setError('planning_action', { message: 'Choisissez de conserver ou décaler le planning.' })
      return
    }
    try {
      const saved = await save.mutateAsync({
        name: v.name,
        start_date: v.start_date || null,
        planned_end_date: v.planned_end_date || null,
        planning_action: changed ? v.planning_action || null : null,
      })
      reset({
        name: saved.name,
        start_date: saved.start_date ?? '',
        planned_end_date: saved.planned_end_date ?? '',
        planning_action: '',
      })
      notify('Projet enregistré.')
      onSaved?.()
    } catch (e) {
      setGeneral(applyApiErrors(e, setError, ['name', 'start_date', 'planned_end_date', 'planning_action']))
    }
  })
  const form = (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
      {general ? <Alert>{general}</Alert> : null}
      <Input label="Nom" required error={formState.errors.name?.message} {...register('name')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Début des travaux"
          type="date"
          disabled={project.status !== 'planifie'}
          hint={project.status !== 'planifie' ? 'Date fixée au démarrage.' : undefined}
          error={formState.errors.start_date?.message}
          {...register('start_date')}
        />
        <Input
          label="Fin prévisionnelle"
          type="date"
          disabled={computed || (changed && action === 'shift')}
          hint={
            changed && action === 'shift'
              ? 'Reprise de la fin des tâches décalées.'
              : computed
                ? 'Calculée d’après la dernière tâche du planning.'
                : undefined
          }
          error={formState.errors.planned_end_date?.message}
          {...register('planned_end_date')}
        />
      </div>
      {/* Tesler : proposer le décalage, sans déplacer silencieusement les tâches. */}
      {changed && dated > 0 ? (
        <div className="bg-fill rounded-xl p-4">
          <Select
            label="Planning existant"
            required
            placeholder="Choisir l’effet sur les tâches"
            options={[
              { value: 'keep', label: 'Conserver les dates des tâches' },
              { value: 'shift', label: 'Décaler le planning avec le début prévu' },
            ]}
            error={formState.errors.planning_action?.message}
            {...register('planning_action')}
          />
          <p className="text-footnote text-label-2 mt-3">
            {dated} tâche(s) datée(s). Le décalage respecte les jours ouvrés, les durées et les dépendances.
          </p>
        </div>
      ) : null}
      <div>
        <Button type="submit" disabled={!formState.isDirty} loading={save.isPending}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
  return compact ? (
    form
  ) : (
    <SettingsSection padded title="Paramètres du projet">
      {form}
    </SettingsSection>
  )
}
