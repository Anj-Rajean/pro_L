import { plans, selectedPlan, singleStorey } from '../architecture/models'
import { levelOptions } from '../architecture/area'
import type { FieldErrors, UseFormRegister } from 'react-hook-form'

import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { MADAGASCAR_REGIONS } from '@/lib/validation'

import { CONSTRUCTION_TYPES, HISTORICAL_CONSTRUCTION_TYPES, FINISH_LEVELS, ROOF_TYPES } from './labels'
import type { CharacteristicsForm } from './schemas'

const REGIONS = MADAGASCAR_REGIONS.map((r) => ({ value: r, label: r }))

/** Champs de CaracteristiqueConstruction, partagés par la simulation et la demande. */
export function CharacteristicsFields<T extends CharacteristicsForm>({
  register,
  floorInput,
  roomsInput,
  model,
  levels,
  setLevels,
  errors,
  legacyMixed = false,
  showRegion = true,
}: {
  roomsInput?: React.ReactNode
  floorInput?: React.ReactNode
  legacyMixed?: boolean
  showRegion?: boolean
  model: string | undefined
  levels: number
  setLevels: (levels: number) => void
  register: UseFormRegister<T>
  errors: FieldErrors<CharacteristicsForm>
}) {
  const reg = register as unknown as UseFormRegister<CharacteristicsForm>
  const compact = singleStorey(selectedPlan(model ?? null))
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      {floorInput ?? (
        <Input
          label="Surface habitable (m²)"
          type="number"
          inputMode="decimal"
          min={9}
          max={2000}
          step="0.01"
          required
          hint="Tous niveaux confondus."
          error={errors.surface?.message}
          {...reg('surface', { valueAsNumber: true })}
        />
      )}
      <Select
        label="Type de maison"
        value={model ?? ''}
        placeholder="Selon les caractéristiques"
        options={plans.map((p) => ({ label: p.style, value: p.name }))}
        hint={compact ? 'RDC uniquement' : undefined}
        error={errors.house_model?.message}
        {...reg('house_model', {
          setValueAs: (value: string) => value || undefined,
          onChange: (event: { target: { value: string } }) => {
            if (singleStorey(selectedPlan(event.target.value))) setLevels(1)
          },
        })}
      />
      <Select
        label="Nombre de niveaux"
        options={
          levels === 5 ? [...levelOptions, { value: '5', label: 'R+4 (ancien dossier)' }] : levelOptions
        }
        disabled={compact}
        required
        error={errors.levels?.message}
        {...reg('levels', {
          valueAsNumber: true,
          ...(floorInput || roomsInput
            ? { onChange: (e: { target: { value: string } }) => setLevels(Number(e.target.value)) }
            : {}),
        })}
      />
      {roomsInput ?? (
        <Input
          label="Nombre de pièces"
          type="number"
          inputMode="numeric"
          min={1}
          max={40}
          required
          error={errors.rooms?.message}
          {...reg('rooms', { valueAsNumber: true })}
        />
      )}{' '}
      <Select
        label="Type de construction"
        options={legacyMixed ? HISTORICAL_CONSTRUCTION_TYPES : CONSTRUCTION_TYPES}
        required
        error={errors.construction_type?.message}
        {...reg('construction_type')}
      />
      <Select
        label="Toiture"
        options={ROOF_TYPES}
        required
        error={errors.roof_type?.message}
        {...reg('roof_type')}
      />
      <Select
        label="Niveau de finition"
        options={FINISH_LEVELS}
        error={errors.finish_level?.message}
        {...reg('finish_level')}
      />
      {showRegion && (
        <Select
          label="Région"
          options={REGIONS}
          placeholder="Non précisée"
          error={errors.region?.message}
          {...reg('region')}
        />
      )}
    </div>
  )
}
