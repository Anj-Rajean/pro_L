import { Component, lazy, Suspense, useMemo, type ReactNode } from 'react'
import { House } from '../landing/components/House'
import { illustration } from '../landing/data/house'
import { useInView } from '../landing/hooks/useInView'
import type { V2Values } from '../ai/aiDetails'
import { preset, type Plan, type Design } from './models'

const Scene = lazy(() => import('./HouseScene'))

class PreviewBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export function HouseThumbnail({ plan }: { plan: Plan }) {
  return (
    <img
      src={`/maisons/${plan.name}.webp`}
      alt={plan.style}
      loading="lazy"
      className="h-full w-full object-contain"
    />
  )
}

export function HousePreview({
  compact = false,
  progress,
  plan,
  values,
  existing = false,
  landArea = 0,
}: {
  plan: Plan
  values: V2Values
  compact?: boolean
  progress?: number
  existing?: boolean
  landArea?: number
}) {
  const [host, seen] = useInView<HTMLDivElement>('180px')
  const visible = seen && typeof window.WebGL2RenderingContext !== 'undefined'
  const levels = Number(values.nb_niveaux)
  const surface = Math.max(
    existing ? 9 : 40,
    Math.min(existing ? 2000 : 500, Number(values.surface_habitable_m2?.replace(',', '.')) || 40),
  )
  const beds = Math.min(20, Number(values.nb_chambres) || 1)
  const premium = values.standing === 'haut_standing'
  const design = useMemo<Design>(
    () => ({
      plan,
      form: {
        ...preset(plan, 'Analamanga'),
        levels,
        surface,
        rooms: beds + 2,
        construction_type:
          values.materiau_mur_principal === 'bois'
            ? 'bois'
            : values.materiau_mur_principal === 'parpaing_creux'
              ? 'beton_arme'
              : 'maconnerie_briques',
        roof_type:
          values.type_toiture === 'tuile'
            ? 'tuiles'
            : values.type_toiture === 'dalle_beton'
              ? 'dalle'
              : 'tole',
        finish_level: premium
          ? 'haut_standing'
          : values.standing === 'economique'
            ? 'economique'
            : 'standard',
      },
      height: Math.min(4, Math.max(2.4, Number(values.hauteur_sous_plafond_m) || 2.8)) + 0.18,
      beds,
      baths: Math.min(16, Number(values.nb_sdb_wc) || 1),
      ratio: plan.ratio * (0.94 + Math.min(0.18, surface / levels / 900)),
      garage: false,
      deck: plan.feature !== 'screen',
      balcony: premium || plan.feature === 'gallery' || plan.feature === 'veranda',
      land: Math.min(surface * 2, landArea),
      angle: 0,
      galvanized: values.type_toiture === 'tole_galva',
      solar: values.installation_solaire,
    }),
    [
      plan,
      levels,
      surface,
      beds,
      premium,
      landArea,
      values.materiau_mur_principal,
      values.type_toiture,
      values.hauteur_sous_plafond_m,
      values.nb_sdb_wc,
      values.standing,
      values.installation_solaire,
    ],
  )
  const fallback =
    compact && progress === undefined ? (
      <HouseThumbnail plan={plan} />
    ) : (
      <House progress={progress} model={illustration(plan, values)} className="h-full w-full p-3" />
    )
  const scene = visible ? (
    <PreviewBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Scene design={design} />
      </Suspense>
    </PreviewBoundary>
  ) : (
    fallback
  )
  if (compact)
    return (
      <div ref={host} className="relative h-full w-full">
        {scene}
      </div>
    )
  return (
    <div
      ref={host}
      className="bg-surface border-separator overflow-hidden rounded-2xl border shadow-sm"
      data-testid="apercu-maison"
      data-model={plan.name}
    >
      <div className="bg-surface-2 relative h-64 sm:h-80">{scene}</div>
      <p className="text-footnote text-label-2 p-3 text-center">
        <span>Illustration indicative</span> · Ne constitue pas un plan architectural validé.
      </p>
    </div>
  )
}
