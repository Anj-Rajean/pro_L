import { Check, ClipboardList, Users, ListChecks } from 'lucide-react'
import { ConstructionHeader, ConstructionSection } from '../business/ConstructionForm'
import { constructionLabel, roofLabel, finishLabel, formatNumber, roomCalculation } from '../business/labels'
import { cn } from '@/lib/cn'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { MADAGASCAR_REGIONS } from '@/lib/regions'
import { cityForRegion } from './cities'
import { CityField, DemandMonthField } from './TerrainFields'
import { monthLabel } from './demandMonth'
import { applyApiErrors } from '@/lib/forms'

import { COMMON_ROOMS } from '../ai/aiDetails'
import { demandLayout, suggestedRooms } from './bedrooms'
import { floorArea, totalArea } from '../architecture/area'
import type { Simulation } from '../business/types'
import { CharacteristicsFields } from '../business/CharacteristicsFields'
import { RoomCountField } from '../business/RoomCountField'
import { LiveHouse } from '../business/LiveHouse'
import { characteristicsPayload } from '../business/schemas'
import { demandDefaults } from './demandDefaults'
import { EngineerPicker } from './EngineerPicker'
import { ModeCards } from './MatchingSection'
import type { MatchingMode } from './matchingTypes'
import {
  DEMAND_FIELDS,
  MAX_BUDGET,
  MIN_BUDGET,
  budgetRange,
  MAX_LAND_AREA,
  demandSchemaFor,
  minimumLandArea,
  type DemandFormInput,
  type DemandFormOutput,
} from './demandSchema'

const REGIONS = MADAGASCAR_REGIONS.map((value) => ({ value, label: value }))
const STEPS = [
  ['Votre projet', ClipboardList],
  ['Mise en relation', Users],
  ['Récapitulatif', ListChecks],
] as const

function areaSummary(total: number, levels: number) {
  const perLevel = floorArea(total, levels)
  const approximate = Number(perLevel.toFixed(2)) !== perLevel
  return (
    (approximate ? '≈ ' : '') +
    formatNumber(perLevel) +
    ' m² par niveau · ' +
    String(levels) +
    (levels === 1 ? ' niveau' : ' niveaux') +
    ' · ' +
    formatNumber(total) +
    ' m² au total'
  )
}

export function DemandForm({
  defaults,
  simulations,
  initialSimulationId,
  linkedSimulation,
  progressive = false,
  initialEngineer,
  submitLabel,
  onSubmit,
}: {
  defaults: DemandFormInput
  initialSimulationId?: string
  linkedSimulation?: Simulation | undefined
  simulations?: Simulation[]
  initialEngineer?: string
  progressive?: boolean
  submitLabel: string
  onSubmit: (payload: Record<string, unknown>) => Promise<void>
}) {
  // Un ancien dossier plus grand peut être corrigé sans augmenter son terrain.
  const maxArea =
    !progressive && !simulations && defaults.land_area > MAX_LAND_AREA ? defaults.land_area : MAX_LAND_AREA
  const floorRef = useRef<HTMLInputElement>(null)
  const [simulationId, setSimulationId] = useState(initialSimulationId ?? '')
  const selected = linkedSimulation ?? simulations?.find((sim) => sim.id === simulationId)
  const [uniformRooms, setUniformRooms] = useState((defaults.rooms - COMMON_ROOMS) % defaults.levels === 0)
  const suggest = useRef(!!simulations)
  const schema = useMemo(() => demandSchemaFor(maxArea, selected), [maxArea, selected])
  const manual = useRef(demandDefaults())
  const stepRef = useRef<HTMLOListElement>(null)
  const [step, setStep] = useState(0)
  const [engineerId, setEngineerId] = useState(initialEngineer)
  const [mode, setMode] = useState<MatchingMode>('direct')
  const [general, setGeneral] = useState<string | null>(null)
  const [pendingFocus, setPendingFocus] = useState<{ field: keyof DemandFormInput }>()
  const {
    reset,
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
    resolver: zodResolver(schema),
    defaultValues: defaults,
    shouldFocusError: false,
  })
  const { errors } = formState
  const [model, levels] = useWatch({ control, name: ['house_model', 'levels'] })
  const [landArea, budget, surface] = useWatch({ control, name: ['land_area', 'budget', 'surface'] })
  const rooms = useWatch({ control, name: 'rooms' })
  const bedrooms = rooms - COMMON_ROOMS
  const { bounds, bathrooms, minimumSurface } = demandLayout(surface, levels, selected)
  const factor = uniformRooms ? levels : 1
  const min = Math.ceil(bounds.min / factor)
  const max = Math.floor(bounds.max / factor)
  const areaNeeded = minimumSurface(min * factor)
  const roomScope = uniformRooms ? 'par niveau' : 'au total'
  const unavailable = bounds.unavailable || max < min
  const roomHint =
    (unavailable
      ? ''
      : (min === max ? String(min) : String(min) + ' à ' + String(max)) +
        (max === 1 ? ' chambre ' : ' chambres ') +
        roomScope +
        ' · ') +
    String(bathrooms) +
    (bathrooms === 1 ? ' salle d’eau prise en compte.' : ' salles d’eau prises en compte.')
  const roomError = !Number.isFinite(surface)
    ? undefined
    : unavailable
      ? 'Prévoyez au moins ' +
        formatNumber(Math.ceil((areaNeeded / levels) * 100) / 100) +
        ' m² par niveau (' +
        String(areaNeeded) +
        ' m² au total).'
      : bedrooms < min * factor || bedrooms > max * factor
        ? 'Choisissez entre ' + String(min) + ' et ' + String(max) + ' chambres ' + roomScope + '.'
        : errors.rooms?.message
  useEffect(() => {
    void trigger('rooms')
  }, [min, max, unavailable, trigger])
  function updateLayout(nextArea: number, nextLevels: number) {
    setValue('surface', nextArea, { shouldValidate: true })
    if (suggest.current && !selected && Number.isFinite(nextArea)) {
      setValue('rooms', suggestedRooms(nextArea, nextLevels), { shouldValidate: true })
    } else if (nextLevels !== levels && uniformRooms && Number.isFinite(bedrooms)) {
      setValue('rooms', (bedrooms / levels) * nextLevels + COMMON_ROOMS, { shouldValidate: true })
    }
    if (nextLevels !== levels) setValue('levels', nextLevels, { shouldValidate: true })
  }
  const region = useWatch({ control, name: 'region' })
  const finish = useWatch({ control, name: 'finish_level' })
  const perLevel = floorArea(surface, levels)
  const minArea = minimumLandArea(surface, levels)
  const areaError =
    landArea < minArea
      ? 'Prévoyez au moins ' + formatNumber(minArea) + ' m² pour ce projet.'
      : landArea > maxArea
        ? formatNumber(maxArea) + ' m² au maximum.'
        : undefined
  const price = budget / surface
  const estimate = selected?.estimate.cost
  const validBudget = budget >= MIN_BUDGET && budget <= MAX_BUDGET
  useEffect(() => {
    if (getFieldState('land_area').invalid) void trigger('land_area')
  }, [minArea, landArea, getFieldState, trigger])
  function goTo(index: number) {
    setStep(index)
    stepRef.current?.focus({ preventScroll: true })
    stepRef.current?.scrollIntoView({ block: 'start' })
  }
  function showFirstError() {
    const first = DEMAND_FIELDS.find((field) => getFieldState(field).invalid)
    if (first) {
      setStep(0)
      setPendingFocus({ field: first })
    }
  }
  useEffect(() => {
    if (pendingFocus?.field === 'surface' && floorRef.current) floorRef.current.focus()
    else if (pendingFocus) setFocus(pendingFocus.field)
  }, [pendingFocus, setFocus])
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await onSubmit({
        ...values,
        ...(simulations ? { simulation_id: simulationId || null } : {}),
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
        if (progressive && step < STEPS.length - 1) {
          e.preventDefault()
          return
        }
        void submit(e)
      }}
      noValidate
      className="flex min-w-0 flex-col gap-5"
    >
      {progressive && (
        <>
          <ConstructionHeader
            category="Demande"
            title="Nouvelle demande de construction"
            description="Décrivez votre projet et choisissez comment trouver un ingénieur pour l’étudier."
            metrics={[
              ['Surface totale', Number.isFinite(surface) ? formatNumber(surface) + ' m²' : '—'],
              ['Niveaux', levels === 1 ? 'RDC' : 'R+' + String(levels - 1)],
              ['Standing', finishLabel(finish)],
            ]}
          />
          <ol
            ref={stepRef}
            tabIndex={-1}
            aria-label="Étapes de création"
            className="border-separator bg-surface grid scroll-mt-28 grid-cols-3 gap-1 rounded-2xl border p-1 shadow-sm outline-none sm:p-1.5"
          >
            {STEPS.map(([label, Icon], index) => (
              <li key={label} className="min-w-0" aria-current={index === step ? 'step' : undefined}>
                <button
                  type="button"
                  disabled={index >= step}
                  onClick={() => goTo(index)}
                  className={cn(
                    'focus-visible:outline-accent flex h-full min-h-12 w-full flex-col items-center justify-center gap-1.5 rounded-xl px-0.5 py-2.5 text-xs leading-tight font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm',
                    index === step
                      ? 'bg-accent text-on-accent font-semibold'
                      : index < step
                        ? 'text-accent hover:bg-accent-soft cursor-pointer'
                        : 'text-label-2',
                  )}
                >
                  {index < step ? (
                    <Check className="bg-accent-soft size-5 shrink-0 rounded-full p-0.5" aria-hidden />
                  ) : (
                    <Icon className="size-5 shrink-0 sm:size-4" aria-hidden />
                  )}
                  <span className="max-w-full text-balance [overflow-wrap:anywhere] max-sm:grid max-sm:flex-auto max-sm:place-items-center">
                    {label}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {general && !simulations ? <Alert>{general}</Alert> : null}
      <div
        hidden={step !== 0}
        className={
          step === 0
            ? cn('grid items-start gap-5', progressive && 'xl:grid-cols-[minmax(0,1fr)_24rem]')
            : 'hidden'
        }
      >
        <div className="grid min-w-0 gap-5">
          <ConstructionSection number="01" title="Votre projet">
            <div className="grid gap-5">
              {simulations?.length ? (
                <Select
                  label="Reprendre une simulation"
                  placeholder="Saisir un nouveau projet"
                  hint={
                    selected
                      ? 'Simulation reprise : ' + areaSummary(selected.surface, selected.levels) + '.'
                      : 'Vous pouvez aussi remplir cette demande sans simulation.'
                  }
                  options={simulations.map((sim) => ({
                    value: sim.id,
                    label: [
                      sim.label,
                      sim.region,
                      areaSummary(sim.surface, sim.levels),
                      new Date(sim.created_at).toLocaleDateString('fr-FR'),
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  }))}
                  value={simulationId}
                  onChange={(event) => {
                    const id = event.target.value
                    const current = getValues()
                    if (!simulationId) manual.current = current
                    const next = id
                      ? demandDefaults(simulations.find((sim) => sim.id === id))
                      : manual.current
                    setUniformRooms((next.rooms - COMMON_ROOMS) % next.levels === 0)
                    setSimulationId(id)
                    reset({
                      ...next,
                      description: current.description,
                      address: current.address,
                      city: cityForRegion(current.city, next.region) || next.city,
                      land_area: current.land_area,
                      desired_start:
                        current.desired_start !== demandDefaults(selected).desired_start
                          ? current.desired_start
                          : next.desired_start,
                      title: current.title && current.title !== selected?.label ? current.title : next.title,
                    })
                    setGeneral(null)
                  }}
                />
              ) : null}

              <Input
                label="Titre"
                required
                maxLength={120}
                error={errors.title?.message}
                {...register('title')}
              />
              <Textarea
                label="Description"
                required
                rows={5}
                maxLength={4000}
                hint="Composition souhaitée, contraintes du terrain, attentes particulières."
                error={errors.description?.message}
                {...register('description')}
              />
            </div>
          </ConstructionSection>
          <ConstructionSection number="02" title="Terrain">
            <div className="grid gap-5 sm:grid-cols-2">
              <Select
                label="Région"
                options={REGIONS}
                placeholder="Non précisée"
                error={errors.region?.message}
                {...register('region', {
                  onChange: () => {
                    const current = getValues('city')
                    if (current && !cityForRegion(current, getValues('region')))
                      setValue('city', '', { shouldDirty: true, shouldValidate: true })
                  },
                })}
              />
              <Controller
                control={control}
                name="city"
                render={({ field }) => (
                  <CityField key={region} region={region} field={field} error={errors.city?.message} />
                )}
              />
              <Input
                className="sm:col-span-2"
                label="Adresse du terrain"
                required
                error={errors.address?.message}
                {...register('address')}
              />
              <div className="grid min-w-0 content-start gap-2">
                <Input
                  label="Surface du terrain (m²)"
                  type="number"
                  inputMode="decimal"
                  min={minArea}
                  max={maxArea}
                  placeholder={'Minimum ' + formatNumber(minArea) + ' m²'}
                  hint={
                    Number.isFinite(perLevel) && perLevel > 0
                      ? 'Le terrain doit couvrir au moins un niveau. Minimum ' +
                        formatNumber(minArea) +
                        ' m², maximum ' +
                        formatNumber(maxArea) +
                        ' m².'
                      : 'Renseignez la surface habitable par niveau pour calculer le minimum.'
                  }
                  step="0.01"
                  error={areaError ?? errors.land_area?.message}
                  {...register('land_area', { valueAsNumber: true })}
                />
                {selected &&
                  Number.isFinite(perLevel) &&
                  perLevel > 0 &&
                  minArea <= maxArea &&
                  !Number.isFinite(landArea) && (
                    <button
                      type="button"
                      className="text-accent text-footnote min-h-11 justify-self-start text-left font-medium hover:underline"
                      onClick={() =>
                        setValue('land_area', minArea, { shouldDirty: true, shouldValidate: true })
                      }
                    >
                      Utiliser le minimum de {formatNumber(minArea)} m²
                    </button>
                  )}
              </div>
              <div className="grid min-w-0 content-start gap-2">
                <Input
                  label="Budget envisagé (Ar)"
                  type="number"
                  inputMode="decimal"
                  placeholder="150 000 000 Ar"
                  min={MIN_BUDGET}
                  max={MAX_BUDGET}
                  step="0.01"
                  hint={
                    validBudget && Number.isFinite(price) && price > 0
                      ? 'Soit ' +
                        formatNumber(price) +
                        ' Ar/m². Vérifiez que ce montant couvre les travaux envisagés.'
                      : 'Facultatif. ' + budgetRange
                  }
                  error={errors.budget?.message}
                  {...register('budget', {
                    valueAsNumber: true,
                    onBlur: () => void trigger('budget'),
                    onChange: () => {
                      if (getFieldState('budget').invalid) void trigger('budget')
                    },
                  })}
                />
                {estimate !== undefined &&
                  estimate >= MIN_BUDGET &&
                  estimate <= MAX_BUDGET &&
                  estimate !== budget && (
                    <button
                      type="button"
                      className="text-accent text-footnote min-h-11 justify-self-start text-left font-medium hover:underline"
                      onClick={() =>
                        setValue('budget', estimate, { shouldDirty: true, shouldValidate: true })
                      }
                    >
                      Reprendre l’estimation de {formatNumber(estimate)} Ar
                    </button>
                  )}
              </div>
              <Controller
                control={control}
                name="desired_start"
                render={({ field }) => (
                  <DemandMonthField
                    field={{
                      ...field,
                      onChange: (value: string) =>
                        setValue('desired_start', value, { shouldDirty: true, shouldValidate: true }),
                    }}
                    error={errors.desired_start?.message}
                  />
                )}
              />
            </div>
          </ConstructionSection>
          <ConstructionSection number="03" title="Caractéristiques de la maison">
            <CharacteristicsFields
              showRegion={false}
              model={model}
              levels={levels}
              setLevels={(v) =>
                updateLayout(Number.isFinite(surface) ? Number(totalArea(String(perLevel), v)) : NaN, v)
              }
              roomsInput={
                <Controller
                  control={control}
                  name="rooms"
                  render={({ field }) => (
                    <div className="min-w-0 sm:col-span-3">
                      <RoomCountField
                        name={field.name}
                        inputRef={field.ref}
                        label="Chambres"
                        unit="chambre"
                        levels={levels}
                        total={Number.isFinite(bedrooms) && bedrooms >= 0 ? String(bedrooms) : ''}
                        uniform={uniformRooms}
                        bounds={bounds}
                        error={roomError}
                        hint={roomHint}
                        onChange={(total) => {
                          if (!selected) suggest.current = false
                          setValue('rooms', total ? Number(total) + COMMON_ROOMS : Number.NaN, {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }}
                      />
                      {Number.isFinite(bedrooms) && bedrooms > 0 && !roomError && (
                        <p className="text-footnote text-label-2 mt-2">
                          {bedrooms} {bedrooms === 1 ? 'chambre' : 'chambres'} + {COMMON_ROOMS} autres pièces
                          = {rooms} pièces au total.
                        </p>
                      )}
                      {!uniformRooms && (
                        <div className="text-footnote mt-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-label-2">
                            Le total du projet est conservé sans supposer une répartition identique.
                          </span>
                          <button
                            type="button"
                            className="text-accent min-h-11 font-semibold hover:underline"
                            onClick={() => {
                              if (bedrooms % levels !== 0)
                                setValue('rooms', Number.NaN, { shouldDirty: true })
                              setUniformRooms(true)
                              setFocus('rooms')
                            }}
                          >
                            Saisir par niveau
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                />
              }
              floorInput={
                <Input
                  label="Surface habitable par niveau (m²)"
                  required
                  type="number"
                  step="any"
                  inputMode="decimal"
                  ref={floorRef}
                  value={Number.isFinite(surface) ? perLevel : ''}
                  onChange={(e) =>
                    updateLayout(
                      e.target.value === '' ? NaN : Number(totalArea(e.target.value, levels)),
                      levels,
                    )
                  }
                  error={errors.surface?.message}
                  hint={
                    Number.isFinite(surface)
                      ? 'Surface totale : ' +
                        surface.toLocaleString('fr-FR') +
                        ' m², sur ' +
                        String(levels) +
                        ' niveau' +
                        (levels > 1 ? 'x' : '') +
                        '.'
                      : 'Niveaux de même surface.'
                  }
                />
              }
              legacyMixed={getValues('construction_type') === 'mixte'}
              register={register}
              errors={errors}
            />
          </ConstructionSection>
        </div>
        <aside className={progressive ? 'min-w-0 xl:sticky xl:top-28' : 'min-w-0'}>
          <LiveHouse
            bathrooms={bathrooms}
            control={control}
            landArea={typeof landArea === 'number' ? landArea : null}
            className="border-separator bg-surface rounded-2xl border p-5 shadow-sm"
          />
        </aside>
      </div>
      {progressive && step === 1 ? <ModeCards value={mode} onChange={setMode} /> : null}
      {progressive && step === 1 ? (
        <div className="bg-surface border-separator grid min-w-0 gap-5 rounded-2xl border p-5 shadow-sm sm:p-6">
          <h2 className="text-headline font-bold">Étapes suivantes</h2>
          {mode === 'direct' ? <EngineerPicker selected={engineerId} onSelect={setEngineerId} /> : null}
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
      {progressive && step === STEPS.length - 1 ? (
        <div className="bg-surface border-separator grid gap-5 rounded-2xl border p-5 shadow-sm sm:p-6">
          <h2 className="text-headline font-bold">Vérifiez votre demande</h2>
          <dl className="divide-separator divide-y">
            {(
              [
                ['Simulation', selected ? selected.label || 'Simulation enregistrée' : 'Sans simulation'],
                ['Titre', getValues('title')],
                ['Description', getValues('description')],
                ['Adresse', getValues('address')],
                ['Ville', getValues('city')],
                ['Région', getValues('region')],
                ['Terrain', Number.isFinite(landArea) ? formatNumber(landArea) + ' m²' : null],
                ['Budget', Number.isFinite(budget) ? formatNumber(budget) + ' Ar' : null],
                ['Début souhaité', monthLabel(getValues('desired_start'))],
                ['Modèle', model],
                ['Surface par niveau', formatNumber(perLevel) + ' m²'],
                ['Surface totale', formatNumber(surface) + ' m²'],
                ['Niveaux', levels],
                ['Chambres', uniformRooms ? roomCalculation(bedrooms, levels, 'chambre') : bedrooms],
                ['Pièces au total', rooms],
                ['Construction', constructionLabel(getValues('construction_type'))],
                ['Toiture', roofLabel(getValues('roof_type'))],
                ['Finition', finishLabel(finish)],
              ] as const
            ).map(([label, value]) =>
              value ? (
                <div key={label} className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr]">
                  <dt className="text-label-2">{label}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere] whitespace-pre-line">{value}</dd>
                </div>
              ) : null,
            )}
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
      {general && simulations ? <Alert>{general}</Alert> : null}
      <div className="flex flex-wrap justify-end gap-3">
        {progressive && step > 0 ? (
          <Button type="button" variant="secondary" onClick={() => goTo(step - 1)}>
            Précédent
          </Button>
        ) : null}
        {progressive && step < STEPS.length - 1 ? (
          <Button
            key="next"
            type="button"
            onClick={(event) => {
              event.preventDefault()
              void trigger().then((valid) => {
                if (valid) goTo(step + 1)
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
