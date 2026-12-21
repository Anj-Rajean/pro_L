import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import type { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/forms'
import { AVAILABILITY_LABELS } from '@/lib/format'
import type { EngineerProfile } from '@/lib/types'
import { emptyToNull, engineerProfileSchema } from '@/lib/validation'

import { useProfile, useUpdateProfile } from './queries'

type Values = z.input<typeof engineerProfileSchema>
const FIELDS = Object.keys(engineerProfileSchema.shape)
const AVAILABILITY = Object.entries(AVAILABILITY_LABELS).map(([value, label]) => ({ value, label }))

function toForm(p: EngineerProfile): Values {
  return {
    intervention_region: p.intervention_region ?? '',
    capacity: p.capacity ?? 5,
    specialization: p.specialization ?? '',
    qualification: p.qualification ?? '',
    years_experience: p.years_experience,
    registration_number: p.registration_number ?? '',
    professional_address: p.professional_address ?? '',
    bio: p.bio ?? '',
    availability: p.availability,
    availability_note: p.availability_note ?? '',
  }
}

function EngineerForm({ initial }: { initial: EngineerProfile }) {
  const update = useUpdateProfile()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, reset, setError, formState } = useForm<Values>({
    resolver: zodResolver(engineerProfileSchema),
    defaultValues: toForm(initial),
  })
  const { errors, isDirty, isSubmitting } = formState
  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      const saved = await update.mutateAsync({
        engineer_profile: emptyToNull(engineerProfileSchema.parse(values)),
      })
      if (saved.engineer_profile) reset(toForm(saved.engineer_profile))
      notify('Profil professionnel enregistré.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, FIELDS, (f) => f.replace(/^engineer_profile\./, '')))
    }
  })
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-6">
      {general ? <Alert>{general}</Alert> : null}
      <Card>
        <h2 className="text-headline mb-4 font-semibold">Disponibilité</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Région d’intervention"
            maxLength={60}
            error={errors.intervention_region?.message}
            {...register('intervention_region')}
          />
          <Input
            label="Capacité de prise en charge"
            type="number"
            min={1}
            max={100}
            error={errors.capacity?.message}
            {...register('capacity')}
          />
          <Select
            label="Statut"
            options={AVAILABILITY}
            error={errors.availability?.message}
            {...register('availability')}
          />
          <Textarea
            label="Précision"
            rows={2}
            hint="Ex. : de retour le 15 janvier."
            className="sm:col-span-2"
            error={errors.availability_note?.message}
            {...register('availability_note')}
          />
        </div>
      </Card>
      <Card>
        <h2 className="text-headline mb-4 font-semibold">Qualifications</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Spécialité"
            placeholder="Structure, béton armé…"
            error={errors.specialization?.message}
            {...register('specialization')}
          />
          <Input
            label="Diplôme ou qualification"
            error={errors.qualification?.message}
            {...register('qualification')}
          />
          <Input
            label="Années d’expérience"
            type="number"
            min={0}
            max={60}
            inputMode="numeric"
            error={errors.years_experience?.message}
            {...register('years_experience')}
          />
          <Input
            label="Numéro d’inscription à l’Ordre"
            error={errors.registration_number?.message}
            {...register('registration_number')}
          />
          <Input
            label="Adresse professionnelle"
            className="sm:col-span-2"
            error={errors.professional_address?.message}
            {...register('professional_address')}
          />
          <Textarea
            label="Présentation"
            rows={5}
            className="sm:col-span-2"
            hint="2 000 caractères maximum."
            error={errors.bio?.message}
            {...register('bio')}
          />
        </div>
      </Card>
      <div className="flex justify-end gap-2">
        <Button
          variant="secondary"
          disabled={!isDirty || isSubmitting}
          onClick={() => reset(toForm(initial))}
        >
          Annuler
        </Button>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}

export function EngineerProfilePage() {
  const profile = useProfile()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const resubmit = useMutation({
    mutationFn: () => api('/users/me/engineer-verification/resubmit', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      notify('Dossier renvoyé pour vérification.')
    },
  })
  if (profile.isPending) return <PageSkeleton />
  if (profile.isError) return <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
  const engineer = profile.data.engineer_profile
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Profil professionnel"
        description="Ces informations aident à attribuer les demandes de construction."
      />
      {engineer ? (
        <div>
          Vérification professionnelle :{' '}
          {engineer.verification_status === 'verified'
            ? 'validée'
            : engineer.verification_status === 'rejected'
              ? 'refusée'
              : engineer.verification_status === 'suspended'
                ? 'suspendue'
                : 'en attente de validation administrative'}
          {engineer.verification_reason ? <p>Motif : {engineer.verification_reason}</p> : null}
          {engineer.verification_status === 'rejected' ? (
            <Button type="button" loading={resubmit.isPending} onClick={() => resubmit.mutate()}>
              Demander un nouvel examen
            </Button>
          ) : null}
          {resubmit.error ? <Alert>Impossible de renvoyer le dossier.</Alert> : null}
        </div>
      ) : null}
      {engineer ? (
        <EngineerForm initial={engineer} />
      ) : (
        <Alert tone="info">Ce profil est réservé aux ingénieurs.</Alert>
      )}
    </div>
  )
}
