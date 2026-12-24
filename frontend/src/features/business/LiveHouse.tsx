import { useWatch, type Control, type FieldValues } from 'react-hook-form'

import { RecordHouse } from '../architecture/RecordHouse'
import { cn } from '@/lib/cn'

import { CHARACTERISTICS_DEFAULTS, type CharacteristicsForm } from './schemas'

const valid = (n: unknown, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : fallback

/** Aperçu actualisé pendant la saisie. Décoratif : une valeur incomplète garde l'aperçu par défaut. */
export function LiveHouse<T extends FieldValues, R>({
  control,
  landArea,
  bathrooms,
  className,
}: {
  control: Control<T, unknown, R>
  bathrooms?: number
  landArea?: number | null
  className?: string
}) {
  const values = useWatch({ control: control as unknown as Control<CharacteristicsForm> })
  const record = {
    house_model: values.house_model,
    rooms: values.rooms,
    ai_parameters: bathrooms ? { details: { nb_sdb_wc: bathrooms } } : null,
    surface: valid(values.surface, CHARACTERISTICS_DEFAULTS.surface),
    levels: Math.min(5, valid(values.levels, CHARACTERISTICS_DEFAULTS.levels)),
    roof_type: values.roof_type ?? CHARACTERISTICS_DEFAULTS.roof_type,
    construction_type: values.construction_type ?? CHARACTERISTICS_DEFAULTS.construction_type,
    finish_level: values.finish_level,
    land_area: landArea && Number.isFinite(landArea) ? landArea : null,
  }
  return (
    <div className={cn('bg-surface-2 rounded-xl p-3', className)}>
      <RecordHouse record={record} />
    </div>
  )
}
