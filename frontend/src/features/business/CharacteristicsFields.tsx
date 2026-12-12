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
  errors,
  legacyMixed = false,
}: {
  legacyMixed?: boolean
  register: UseFormRegister<T>
  errors: FieldErrors<CharacteristicsForm>
}) {
  const reg = register as unknown as UseFormRegister<CharacteristicsForm>
  return (
    <div className="grid gap-5 sm:grid-cols-3">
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
      <Input
        label="Nombre de niveaux"
        type="number"
        inputMode="numeric"
        min={1}
        max={5}
        required
        error={errors.levels?.message}
        {...reg('levels', { valueAsNumber: true })}
      />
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
      <Select
        label="Région"
        options={REGIONS}
        placeholder="Non précisée"
        error={errors.region?.message}
        {...reg('region')}
      />
    </div>
  )
}
