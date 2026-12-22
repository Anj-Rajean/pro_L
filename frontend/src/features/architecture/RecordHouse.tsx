import { HousePreview, HouseThumbnail } from './HousePreview'
import { planFor, type HouseRecord } from './recordPlan'
import { singleStorey } from './models'
import { House } from '../landing/components/House'
import { illustration } from '../landing/data/house'
import { cn } from '@/lib/cn'

export function RecordHouse({
  record,
  className,
  card = false,
  interactive = false,
  progress,
}: {
  record: HouseRecord
  className?: string
  card?: boolean
  interactive?: boolean
  progress?: number
}) {
  const plan = planFor(record)
  const levels = singleStorey(plan) ? 1 : Math.max(1, Math.min(5, Math.round(record.levels) || 1))
  const parameters = record.ai_parameters
  const details = parameters?.details as Record<string, unknown> | undefined
  function detail(field: string, fallback: number | string) {
    const value = details?.[field]
    return String(typeof value === 'string' || typeof value === 'number' ? value : fallback)
  }
  const roof =
    record.roof_type === 'tuiles'
      ? 'tuile'
      : record.roof_type === 'dalle'
        ? 'dalle_beton'
        : parameters?.type_toiture === 'tole_galva'
          ? 'tole_galva'
          : 'tole_bac_prelaquee'
  const values = {
    surface_habitable_m2: String(record.surface),
    nb_niveaux: String(levels),
    materiau_mur_principal:
      record.construction_type === 'beton_arme'
        ? 'parpaing_creux'
        : record.construction_type === 'bois'
          ? 'bois'
          : 'brique_cuite',
    type_toiture: roof,
    standing: record.finish_level ?? 'standard',
    nb_chambres: detail('nb_chambres', Math.max(1, (record.rooms ?? plan.beds + 2) - 2)),
    nb_sdb_wc: detail('nb_sdb_wc', 1),
    hauteur_sous_plafond_m: detail('hauteur_sous_plafond_m', 2.8),
    installation_solaire: detail('installation_solaire', 'aucune'),
  }
  if (card) {
    return (
      <div
        className={cn('flex items-center justify-center overflow-hidden', className)}
        data-model={plan.name}
        title={plan.style}
      >
        {interactive ? (
          <HousePreview
            plan={plan}
            values={values}
            existing
            compact
            progress={progress}
            landArea={record.land_area ?? 0}
          />
        ) : progress !== undefined ? (
          <House model={illustration(plan, values)} progress={progress} className="h-full w-full p-2" />
        ) : (
          <HouseThumbnail plan={plan} />
        )}
      </div>
    )
  }
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-label-2 text-footnote mb-2">
        {record.house_model ? plan.style : 'Aperçu selon les caractéristiques'}
      </p>
      <HousePreview plan={plan} values={values} existing landArea={record.land_area ?? 0} />
    </div>
  )
}
