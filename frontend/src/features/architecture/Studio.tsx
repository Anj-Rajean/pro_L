import { Footprint } from './Footprint'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useWatch, type Control } from 'react-hook-form'
import { Select } from '@/components/ui/Select'
import type { CharacteristicsForm } from '../business/schemas'
import type { AiProjectResult } from '../ai/types'
import { constructionLabel, roofLabel, levelsLabel, formatNumber } from '../business/labels'
import { layout, plans } from './models'
import { Viewer } from './Viewer'

function visualDefaults(plan: (typeof plans)[number]) {
  return {
    ratio: plan.ratio,
    land: 0,
    angle: 0,
    garage: plan.feature === 'garage',
    deck: plan.feature !== 'bare',
    balcony: true,
  }
}

export function Studio({
  plan,
  choose,
  control,
  children,
  details,
  result,
}: {
  plan: (typeof plans)[number]
  choose: (plan: (typeof plans)[number]) => void
  control: Control<CharacteristicsForm>
  children: ReactNode
  details: Record<string, string> | null
  result: AiProjectResult | null
}) {
  const raw = useWatch({ control })
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value || min))
  const form = {
    ...raw,
    surface: clamp(raw.surface ?? 9, 9, 2000),
    levels: Math.round(clamp(raw.levels ?? 1, 1, 5)),
    rooms: Math.round(clamp(raw.rooms ?? 1, 1, 40)),
  } as CharacteristicsForm
  const [options, set] = useState(() => visualDefaults(plan))
  const wings = layout(plan, form.surface, form.levels, options.ratio)
  const beds = Number(details?.nb_chambres) || plan.beds
  const baths = Number(details?.nb_sdb_wc) || 2
  const height = clamp(Number(details?.hauteur_sous_plafond_m?.replace(',', '.')) || 3, 2.7, 3.5)
  const mobile = useMediaQuery('(max-width: 47.99rem)')
  return (
    <div className="studio">
      <details open={!mobile}>
        <summary>
          Construction{' '}
          <span className="text-accent text-sm md:hidden">
            {levelsLabel(form.levels)} · {form.rooms} pièces
          </span>
        </summary>
        <div className="studio-fields">{children}</div>
      </details>
      <div className="min-w-0">
        <div className="mb-3 flex items-end justify-between gap-3">
          <Select
            label="Architecture"
            className="min-w-0 flex-1"
            value={plan.name}
            options={plans.map((p) => ({
              value: p.name,
              label: p.style,
            }))}
            onChange={(e) => {
              const next = plans.find((p) => p.name === e.target.value)
              if (next) {
                set(visualDefaults(next))
                choose(next)
              }
            }}
          />
          <Link className="text-accent py-3 text-sm font-semibold" to="/#modeles">
            Catalogue
          </Link>
        </div>
        <Viewer
          design={{ ...options, plan, balcony: options.deck && options.balcony, form, beds, baths, height }}
        />
      </div>
      <details open={!mobile}>
        <summary>
          Votre projet <span className="text-label-2 text-sm font-normal md:hidden">Terrain et options</span>
        </summary>
        <div className="grid gap-3 text-sm">
          <div className="flex items-center gap-3">
            <Footprint plan={{ ...plan, ...form, ratio: options.ratio }} />
            <div>
              <strong className="text-headline">{plan.style}</strong>
              <p className="text-label-2">{levelsLabel(form.levels)}</p>
            </div>
          </div>
          <p>
            {constructionLabel(form.construction_type)} · {roofLabel(form.roof_type)}
          </p>
          <p>
            {beds} ch. · {baths} salles d’eau · {height} m sous plafond
          </p>
          {form.construction_type === 'bois' && (
            <p className="text-warning">
              Précisez les murs dans « Détails du projet ». L’estimation ne couvre pas l’ossature bois.
            </p>
          )}
          {result ? (
            <p role="status" className="text-accent font-semibold">
              {formatNumber(result.cost_mga / 1000000)} M Ar · {result.duration_total_days} jours
            </p>
          ) : (
            <p className="text-label-2">Lancez l’estimation pour chiffrer ce projet.</p>
          )}
          {(details?.materiau_mur_principal || details?.type_toiture) && (
            <p className="text-warning">
              Les précisions IA priment pour le calcul. L’aperçu conserve les matériaux généraux.
            </p>
          )}
          <hr className="border-separator" />
          <strong>Aperçu uniquement</strong>
          <p className="text-label-2 text-footnote">
            Options hors calcul et hors sauvegarde. Changer d’architecture rétablit les caractéristiques du
            modèle.
          </p>
          {(
            [
              ['ratio', 'Largeur / profondeur', 0.75, 2.3, 0.01],
              ['angle', 'Orientation (°)', 0, 360, 5],
              ['land', 'Terrain indicatif (m²)', 0, 3000, 25],
            ] as const
          ).map(([key, label, min, max, step]) => (
            <label key={key}>
              {label} · {options[key] || (key === 'land' ? 'Auto' : 0)}
              <input
                className="accent-accent block w-full"
                type="range"
                min={min}
                max={max}
                step={step}
                value={options[key]}
                onChange={(e) => set({ ...options, [key]: +e.target.value })}
              />
            </label>
          ))}
          <p>
            {wings
              .map((a) => formatNumber(+a.w.toFixed(1)) + ' × ' + formatNumber(+a.d.toFixed(1)) + ' m')
              .join(' · ')}
          </p>
          {options.land > 0 &&
            options.land < wings.reduce((s, a) => s + a.w * a.d, 0) + (options.garage ? 20 : 0) && (
              <p role="alert">Terrain inférieur à l’emprise du bâtiment.</p>
            )}
          <div className="flex flex-wrap gap-3">
            {(
              [
                ['deck', 'Terrasse'],
                ['garage', 'Garage'],
                ['balcony', 'Balcon'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  disabled={key === 'balcony' && (form.levels === 1 || !options.deck)}
                  checked={options[key] && (key !== 'balcony' || (form.levels > 1 && options.deck))}
                  onChange={() => set({ ...options, [key]: !options[key] })}
                />{' '}
                {label}
              </label>
            ))}
          </div>
        </div>
      </details>
    </div>
  )
}
