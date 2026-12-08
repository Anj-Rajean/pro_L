import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { applyApiErrors } from '@/lib/forms'

import type { ProjectDetail } from '../business/types'
import { useProjectAction } from './useProjectAction'

const settingsSchema = z
  .object({
    name: z.string().trim().min(1, 'Ce champ est obligatoire.').max(120, '120 caractères au maximum.'),
    start_date: z.string(),
    planned_end_date: z.string(),
  })
  .refine((v) => !v.start_date || !v.planned_end_date || v.planned_end_date >= v.start_date, {
    path: ['planned_end_date'],
    error: 'La fin prévue précède le début.',
  })
type SettingsForm = z.infer<typeof settingsSchema>

/** Nom et dates du projet, modifiables par l'ingénieur responsable. */
export function ProjectSettings({ project }: { project: ProjectDetail }) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState, reset } = useForm<SettingsForm>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: project.name,
      start_date: project.start_date ?? '',
      planned_end_date: project.planned_end_date ?? '',
    },
  })
  const save = useProjectAction<Record<string, unknown>>(project.id, (body) => ({
    path: `/projects/${project.id}`,
    method: 'PUT',
    body,
  }))
  const submit = handleSubmit(async (v) => {
    setGeneral(null)
    try {
      const saved = await save.mutateAsync({
        name: v.name,
        start_date: v.start_date || null,
        planned_end_date: v.planned_end_date || null,
      })
      reset({
        name: saved.name,
        start_date: saved.start_date ?? '',
        planned_end_date: saved.planned_end_date ?? '',
      })
      notify('Projet enregistré.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['name', 'start_date', 'planned_end_date']))
    }
  })
  return (
    <SettingsSection padded title="Paramètres du projet">
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Nom" required error={formState.errors.name?.message} {...register('name')} />
          <Input
            label="Début des travaux"
            type="date"
            disabled={project.status !== 'planifie'}
            hint={project.status !== 'planifie' ? 'Fixée au démarrage des travaux.' : undefined}
            error={formState.errors.start_date?.message}
            {...register('start_date')}
          />
          <Input
            label="Fin prévue"
            type="date"
            error={formState.errors.planned_end_date?.message}
            {...register('planned_end_date')}
          />
        </div>
        <div>
          <Button type="submit" variant="secondary" disabled={!formState.isDirty} loading={save.isPending}>
            Enregistrer
          </Button>
        </div>
      </form>
    </SettingsSection>
  )
}
