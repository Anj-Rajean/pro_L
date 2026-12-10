import { useWatch, type Control, type FieldValues } from 'react-hook-form'

import { HouseIllustration, specOf } from '@/components/house-illustration'
import { cn } from '@/lib/cn'

import { CHARACTERISTICS_DEFAULTS, type CharacteristicsForm } from './schemas'

const valid = (n: unknown, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : fallback

/** Aperçu actualisé pendant la saisie. Décoratif : une valeur incomplète garde l'aperçu par défaut. */
export function LiveHouse<T extends FieldValues, R>({
  control,
  landArea,
  className,
}: {
  control: Control<T, unknown, R>
  landArea?: number | null
  className?: string
}) {
  const values = useWatch({ control: control as unknown as Control<CharacteristicsForm> })
  const spec = specOf({
    surface: valid(values.surface, CHARACTERISTICS_DEFAULTS.surface),
    levels: Math.min(5, valid(values.levels, CHARACTERISTICS_DEFAULTS.levels)),
    roof_type: values.roof_type ?? CHARACTERISTICS_DEFAULTS.roof_type,
    construction_type: values.construction_type ?? CHARACTERISTICS_DEFAULTS.construction_type,
    finish_level: values.finish_level,
    land_area: landArea && Number.isFinite(landArea) ? landArea : null,
  })
  return (
    <div className={cn('bg-surface-2 rounded-xl p-3', className)} data-testid="apercu-maison">
      <HouseIllustration {...spec} size="large" note className="h-64 sm:h-72" />
    </div>
  )
}
