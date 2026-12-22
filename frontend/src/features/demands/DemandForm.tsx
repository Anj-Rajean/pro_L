import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { EngineerDirectory } from './EngineerDirectory'
import { ModeCards } from './MatchingSection'
import type { MatchingMode } from './matchingTypes'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { today } from '@/lib/format'
import { applyApiErrors } from '@/lib/forms'

import { CharacteristicsFields } from '../business/CharacteristicsFields'
import { LiveHouse } from '../business/LiveHouse'
import { characteristicsPayload } from '../business/schemas'
import {
  DEMAND_FIELDS,
  MAX_BUDGET,
  MAX_LAND_AREA,
  MAX_START,
  demandSchema,
  type DemandFormInput,
  type DemandFormOutput,
} from './demandSchema'

export function DemandForm({
  defaults,
  progressive = false,
  initialEngineer,
  submitLabel,
  onSubmit,
}: {
  defaults: DemandFormInput
  initialEngineer?: string
  progressive?: boolean
  submitLabel: string
  onSubmit: (payload: Record<string, unknown>) => Promise<void>
}) {
  const [step, setStep] = useState(0)
  const [engineerId, setEngineerId] = useState(initialEngineer)
  const [mode, setMode] = useState<MatchingMode>('direct')
  const [general, setGeneral] = useState<string | null>(null)
  const [pendingFocus, setPendingFocus] = useState<{ field: keyof DemandFormInput }>()
  const {
    register,
    handleSubmit,
    setError,
    formState,
    control,
    trigger,
    getValues,
    setValue,
    getFieldState,
    setFocus,
  } = useForm<DemandFormInput, unknown, DemandFormOutput>({
    resolver: zodResolver(demandSchema),
    defaultValues: defaults,
    shouldFocusError: false,
  })
  const { errors } = formState
  const [model, levels] = useWatch({ control, name: ['house_model', 'levels'] })
  const [landArea, budget, surface] = useWatch({ control, name: ['land_area', 'budget', 'surface'] })
  const price = budget / surface
  function showFirstError() {
    const first = DEMAND_FIELDS.find((field) => getFieldState(field).invalid)
    if (first) {
      setStep(0)
      setPendingFocus({ field: first })
    }
  }
  useEffect(() => {
    if (pendingFocus) setFocus(pendingFocus.field)
  }, [pendingFocus, setFocus])
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await onSubmit({
        ...values,
        ...characteristicsPayload(values),
        ...(progressive
          ? { matching_mode: mode, selected_engineer_id: mode === 'direct' ? (engineerId ?? null) : null }
          : {}),
      })
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, DEMAND_FIELDS))
      showFirstError()
    }
  }, showFirstError)
  return (
    <form
      onSubmit={(e) => {
        if (progressive && step < 3) {
          e.preventDefault()
          return
        }
        void submit(e)
      }}
      noValidate
      className="flex flex-col gap-8"
    >
      {progressive ? (
        <ol aria-label="Étapes de création" className="flex flex-wrap gap-4">
          {['Votre projet', 'Mise en relation', 'Étapes suivantes', 'Récapitulatif'].map((label, index) => (
            <li key={label} aria-current={index === step ? 'step' : undefined}>
              {index + 1}. {label}
            </li>
          ))}
        </ol>
      ) : null}
      {general ? <Alert>{general}</Alert> : null}
      <fieldset
        hidden={progressive && step !== 0}
        className={progressive && step !== 0 ? 'hidden' : 'flex flex-col gap-5'}
      >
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
      <fieldset
        hidden={progressive && step !== 0}
        className={progressive && step !== 0 ? 'hidden' : 'flex flex-col gap-5'}
      >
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
            max={MAX_LAND_AREA}
            step="0.01"
            error={errors.land_area?.message}
            {...register('land_area', { valueAsNumber: true })}
          />
          <Input
            label="Budget envisagé (Ar)"
            type="number"
            inputMode="decimal"
            min={0.01}
            max={MAX_BUDGET}
            step="0.01"
            hint={
              Number.isFinite(price) && price > 0
                ? `Soit ${price < 0.01 ? 'moins de 0,01' : price.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Ar/m². Vérifiez que ce montant couvre les travaux envisagés.`
                : undefined
            }
            error={errors.budget?.message}
            {...register('budget', { valueAsNumber: true })}
          />
          <Input
            label="Début des travaux souhaité"
            type="date"
            min={today()}
            max={MAX_START}
            error={errors.desired_start?.message}
            {...register('desired_start')}
          />
        </div>
      </fieldset>
      <fieldset
        hidden={progressive && step !== 0}
        className={progressive && step !== 0 ? 'hidden' : 'flex flex-col gap-5'}
      >
        <legend className="text-headline mb-4 font-semibold">Caractéristiques de la maison</legend>
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
          <CharacteristicsFields
            model={model}
            levels={levels}
            setLevels={(v) => setValue('levels', v, { shouldValidate: true })}
            legacyMixed={defaults.construction_type === 'mixte'}
            register={register}
            errors={errors}
          />
          <LiveHouse control={control} landArea={typeof landArea === 'number' ? landArea : null} />
        </div>
      </fieldset>
      {progressive && step === 1 ? <ModeCards value={mode} onChange={setMode} /> : null}
      {progressive && step === 2 ? (
        <div>
          <h2 className="font-semibold">Votre mise en relation</h2>
          {mode === 'direct' ? <EngineerDirectory selected={engineerId} onSelect={setEngineerId} /> : null}
          <p>
            {mode === 'open'
              ? 'Votre demande sera publiée selon la politique de modération. Comparez les candidatures depuis le détail de votre demande.'
              : mode === 'assisted'
                ? 'Les recommandations seront calculées à partir des caractéristiques de votre demande. Vous choisirez le professionnel à inviter.'
                : 'Vous pourrez consulter l’annuaire des ingénieurs vérifiés et inviter le professionnel de votre choix.'}
          </p>
          <p>
            L’ingénieur doit confirmer sa prise en charge avant de planifier une visite. Vos coordonnées
            restent confidentielles avant cette confirmation.
          </p>
        </div>
      ) : null}
      {progressive && step === 3 ? (
        <div>
          <h2 className="font-semibold">Vérifiez votre demande</h2>
          <dl className="grid gap-2">
            {Object.entries(getValues()).map(([key, value]) => (
              <div key={key}>
                <dt>
                  {(
                    {
                      title: 'Titre',
                      description: 'Description',
                      address: 'Adresse',
                      city: 'Ville',
                      land_area: 'Terrain (m²)',
                      budget: 'Budget (Ar)',
                      desired_start: 'Début souhaité',
                      surface: 'Surface (m²)',
                      levels: 'Niveaux',
                      rooms: 'Pièces',
                      construction_type: 'Construction',
                      roof_type: 'Toiture',
                      finish_level: 'Finition',
                      region: 'Région',
                    } as Record<string, string>
                  )[key] ?? key}
                </dt>
                <dd>
                  {typeof value === 'number' && Number.isNaN(value)
                    ? 'Non précisé'
                    : String(value || 'Non précisé')}
                </dd>
              </div>
            ))}
          </dl>
          <p>
            Mode :{' '}
            {mode === 'open'
              ? 'Recevoir des candidatures'
              : mode === 'assisted'
                ? 'Recherche assistée'
                : 'Choix direct'}
          </p>
        </div>
      ) : null}
      <div className="flex gap-3">
        {progressive && step > 0 ? (
          <Button type="button" variant="secondary" onClick={() => setStep(step - 1)}>
            Précédent
          </Button>
        ) : null}
        {progressive && step < 3 ? (
          <Button
            key="next"
            type="button"
            onClick={(event) => {
              event.preventDefault()
              void trigger().then((valid) => {
                if (valid) setStep(step + 1)
                else showFirstError()
              })
            }}
          >
            Continuer
          </Button>
        ) : (
          <Button key="submit" type="submit" size="lg" loading={formState.isSubmitting}>
            {submitLabel}
          </Button>
        )}
      </div>
    </form>
  )
}
