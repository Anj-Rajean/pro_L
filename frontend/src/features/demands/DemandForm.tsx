import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { applyApiErrors } from '@/lib/forms'

import { CharacteristicsFields } from '../business/CharacteristicsFields'
import { LiveHouse } from '../business/LiveHouse'
import { characteristicsPayload } from '../business/schemas'
import { DEMAND_FIELDS, demandSchema, type DemandFormInput, type DemandFormOutput } from './demandSchema'

export function DemandForm({
  defaults,
  submitLabel,
  onSubmit,
}: {
  defaults: DemandFormInput
  submitLabel: string
  onSubmit: (payload: Record<string, unknown>) => Promise<void>
}) {
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState, control } = useForm<
    DemandFormInput,
    unknown,
    DemandFormOutput
  >({
    resolver: zodResolver(demandSchema),
    defaultValues: defaults,
  })
  const { errors } = formState
  const landArea = useWatch({ control, name: 'land_area' })
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await onSubmit({ ...values, ...characteristicsPayload(values) })
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, DEMAND_FIELDS))
    }
  })
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8">
      {general ? <Alert>{general}</Alert> : null}
      <fieldset className="flex flex-col gap-5">
        <legend className="text-headline mb-4 font-semibold">Votre projet</legend>
        <Input label="Titre" required maxLength={120} error={errors.title?.message} {...register('title')} />
        <Textarea
          label="Description"
          required
          rows={5}
          maxLength={4000}
          hint="Composition souhaitée, contraintes du terrain, attentes particulières."
          error={errors.description?.message}
          {...register('description')}
        />
      </fieldset>
      <fieldset className="flex flex-col gap-5">
        <legend className="text-headline mb-4 font-semibold">Terrain</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Adresse du terrain"
            required
            error={errors.address?.message}
            {...register('address')}
          />
          <Input label="Ville" required error={errors.city?.message} {...register('city')} />
          <Input
            label="Surface du terrain (m²)"
            type="number"
            inputMode="decimal"
            min={20}
            error={errors.land_area?.message}
            {...register('land_area', { valueAsNumber: true })}
          />
          <Input
            label="Budget envisagé (Ar)"
            type="number"
            inputMode="numeric"
            min={1}
            error={errors.budget?.message}
            {...register('budget', { valueAsNumber: true })}
          />
          <Input
            label="Début des travaux souhaité"
            type="date"
            error={errors.desired_start?.message}
            {...register('desired_start')}
          />
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-5">
        <legend className="text-headline mb-4 font-semibold">Caractéristiques de la maison</legend>
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
          <CharacteristicsFields
            legacyMixed={defaults.construction_type === 'mixte'}
            register={register}
            errors={errors}
          />
          <LiveHouse control={control} landArea={typeof landArea === 'number' ? landArea : null} />
        </div>
      </fieldset>
      <div>
        <Button type="submit" size="lg" loading={formState.isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
