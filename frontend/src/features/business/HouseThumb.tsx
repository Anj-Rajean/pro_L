import { House } from '@/features/landing/components/House'
import { simulatedHouse, type Roof } from '@/features/landing/data/house'
import { cn } from '@/lib/cn'

/** Illustration indicative, dessinée d'après les caractéristiques saisies. Décorative. */
export function HouseThumb({
  house,
  className,
}: {
  house: { surface: number; levels: number; roof_type: string; construction_type: string }
  className?: string
}) {
  const footprint = Math.sqrt(house.surface / house.levels / 100)
  return (
    <div
      aria-hidden="true"
      className={cn('bg-surface-2 flex items-end justify-center overflow-hidden', className)}
    >
      <House
        model={simulatedHouse({
          levels: Math.min(house.levels, 3),
          size: Math.max(0.75, Math.min(1.25, footprint)),
          roof: house.roof_type as Roof,
          structure: house.construction_type,
        })}
        className="h-full max-h-full max-w-full p-2"
      />
    </div>
  )
}
