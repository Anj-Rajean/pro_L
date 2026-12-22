import { withLevels } from '../architecture/area'
import { type Plan, singleStorey } from '../architecture/models'
import { AreaField, HouseSelect } from '../architecture/HouseFields'
import { Link } from 'react-router'

import { Field, controlClass } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'

import { V2Field } from '../ai/AiDetailsFields'
import { StartMonthPicker } from '../ai/StartMonthPicker'
import { roomBounds, v2QueryString, type V2Values } from '../ai/aiDetails'
import type { AiCatalog } from '../ai/types'

type Props = {
  plan: Plan
  setPlan: (plan: Plan) => void
  totalFields: string[]
  catalog: AiCatalog
  values: V2Values
  errors: Record<string, string>
  onChange: (next: V2Values, field?: string) => void
  projectName: string
  onProjectNameChange: (name: string) => void
  projectNameError: string | null
}

function RangeField({
  catalog,
  field,
  label,
  unit,
  values,
  errors,
  onChange,
  uniform = false,
  step = 1,
}: Pick<Props, 'catalog' | 'values' | 'errors' | 'onChange'> & {
  field: string
  label: string
  unit?: string
  uniform?: boolean
  step?: number
}) {
  const [lower, upper] = catalog.v2_bounds[field] ?? [0, 100]
  const levels = Number(values.nb_niveaux)
  const rooms = field === 'nb_chambres' || field === 'nb_sdb_wc'
  const bounds = rooms ? roomBounds(catalog, values, field) : { min: lower, max: upper, unavailable: false }
  const total = values[field] ?? ''
  const factor = uniform ? levels : 1
  const min = Math.ceil(bounds.min / factor)
  const max = Math.max(min, Math.floor(bounds.max / factor))
  const unavailable = bounds.unavailable || bounds.max < min * factor
  const raw = total && uniform ? String(Number(total) / levels) : total
  const parsed = Number(raw)
  const update = (value: string) => {
    if (uniform && !Number.isInteger(Number(value))) return
    const next = value && uniform ? String(Number(value) * levels) : value
    onChange({ ...values, [field]: next }, field)
  }
  const unitName = (count: number) =>
    field === 'nb_chambres'
      ? count === 1
        ? 'chambre'
        : 'chambres'
      : count === 1
        ? 'salle d’eau'
        : 'salles d’eau'
  const sliderValue = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : min
  return (
    <div className="min-w-0">
      <Field
        label={rooms ? label + (uniform ? ' par niveau' : ' au total') : label}
        error={errors[field]}
        required
      >
        {(props) => (
          <div className="relative">
            <input
              {...props}
              className={`${controlClass} pr-14 font-semibold tabular-nums`}
              type="number"
              min={min}
              max={max}
              step={step}
              value={raw}
              onChange={(e) => update(e.target.value)}
            />
            {unit ? (
              <span className="text-label-3 pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sm">
                {unit}
              </span>
            ) : null}
          </div>
        )}
      </Field>
      {uniform && raw && (
        <p
          className="bg-accent-soft text-accent text-footnote mt-3 rounded-xl px-3 py-2 font-semibold tabular-nums"
          aria-live="polite"
        >
          {parsed} {unitName(parsed)} × {levels} {levels === 1 ? 'niveau' : 'niveaux'} = {total}{' '}
          {unitName(Number(total))}
        </p>
      )}
      {unavailable ? (
        <p className="text-footnote text-label-2 mt-2">
          Ajustez la surface ou la composition pour réactiver le curseur.
        </p>
      ) : (
        <>
          <input
            aria-label={`Ajuster ${label.toLowerCase()}`}
            className="mt-3 w-full cursor-pointer accent-[var(--c-accent)]"
            type="range"
            min={min}
            max={max}
            step={step}
            value={sliderValue}
            onChange={(e) => update(e.target.value)}
          />
          <div className="text-label-3 flex justify-between text-xs tabular-nums">
            <span>
              {min}
              {unit ? ` ${unit}` : ''}
            </span>
            <span>
              {max}
              {unit ? ` ${unit}` : ''}
            </span>
          </div>
        </>
      )}
    </div>
  )
}

function Section({ number, title, children }: { number: string; title: string; children: React.ReactNode }) {
  return (
    <section className="border-separator bg-surface rounded-2xl border p-5 shadow-sm sm:p-6">
      <div className="border-separator mb-5 flex items-center gap-3 border-b pb-4">
        <span className="bg-accent-soft text-accent flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold">
          {number}
        </span>
        <h2 className="text-headline font-bold">{title}</h2>
      </div>
      {children}
    </section>
  )
}

export function SimulationConfigFields({
  plan,
  setPlan,
  totalFields,
  catalog,
  values,
  errors,
  onChange,
  projectName,
  onProjectNameChange,
  projectNameError,
}: Props) {
  const levels = Number(values.nb_niveaux)

  const change = (field: string, value: string) => {
    const next: V2Values = field === 'nb_niveaux' ? withLevels(values, value) : { ...values, [field]: value }
    if (field === 'nb_niveaux') {
      for (const key of ['nb_chambres', 'nb_sdb_wc']) {
        const total = values[key]
        if (total && !totalFields.includes(key)) next[key] = String((Number(total) / levels) * Number(value))
      }
    }
    onChange(next, field)
  }
  const v2 = (field: string, label?: string) => (
    <V2Field
      key={field}
      catalog={catalog}
      field={field}
      label={label}
      values={values}
      onChange={(next) => onChange(next, field)}
      error={
        field === 'nature_sol' && errors.mur_soutenement_m2
          ? 'Pour cette pente, complétez les informations de soutènement dans le formulaire détaillé.'
          : errors[field]
      }
    />
  )
  return (
    <div className="grid gap-5">
      <Section number="01" title="Informations générales">
        <div className="grid gap-5 md:grid-cols-2">
          <Input
            label="Nom du projet"
            required
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            error={projectNameError ?? undefined}
            maxLength={120}
          />
          {v2('region', 'Région du chantier')}
          <div className="md:col-span-2">
            <HouseSelect
              plan={plan}
              onChange={(p) => {
                setPlan(p)
                if (singleStorey(p)) change('nb_niveaux', '1')
              }}
            />
          </div>
          <AreaField
            slider
            values={values}
            error={errors.surface_habitable_m2}
            onChange={(v) => change('surface_habitable_m2', v)}
          />
          <fieldset className="min-w-0" disabled={singleStorey(plan)}>
            <legend className="text-label-2 text-footnote mb-1.5 font-medium">Nombre de niveaux</legend>
            <div className="grid grid-cols-4 gap-2">
              {['RDC', 'R+1', 'R+2', 'R+3'].map((label, index) => {
                const selected = levels === index + 1
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => change('nb_niveaux', String(index + 1))}
                    className={`focus-visible:outline-accent flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${selected ? 'border-accent bg-accent text-on-accent' : 'border-control bg-surface text-label-2 hover:border-accent hover:bg-accent-soft hover:text-accent'}`}
                  >
                    <svg
                      viewBox="0 0 32 32"
                      className="size-8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M4 29h24M13 29v-5h6v5" />
                      <path d={`M7 29V${21 - index * 6}h18V29`} />
                      {Array.from({ length: index }, (_, floor) => (
                        <path key={floor} d="M11 18h3m4 0h3" transform={`translate(0 ${-floor * 6})`} />
                      ))}
                    </svg>
                    {label}
                  </button>
                )
              })}
            </div>
            {errors.nb_niveaux ? (
              <p className="text-danger text-footnote mt-1" role="alert">
                {errors.nb_niveaux}
              </p>
            ) : null}
          </fieldset>
          <fieldset className="md:col-span-2">
            <legend className="text-label-2 text-footnote mb-2 font-medium">Standing de construction</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {Object.entries(catalog.v2_choices.standing ?? {}).map(([value, label]) => (
                <label
                  key={value}
                  className={`border-separator flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors ${values.standing === value ? 'border-accent bg-accent-soft text-accent' : 'hover:border-accent/50'}`}
                >
                  <input
                    type="radio"
                    name="simulation-standing"
                    value={value}
                    checked={values.standing === value}
                    onChange={() => change('standing', value)}
                    className="accent-[var(--c-accent)]"
                  />
                  {label}
                </label>
              ))}
            </div>
            {errors.standing ? (
              <p className="text-danger text-footnote mt-1" role="alert">
                {errors.standing}
              </p>
            ) : null}
          </fieldset>
        </div>
      </Section>

      <Section number="02" title="Construction et terrain">
        <div className="grid gap-5 md:grid-cols-2">
          {v2('materiau_mur_principal', 'Matériau des murs')}
          {v2('type_toiture', 'Toiture')}
          {v2('zone_urbaine_rurale', 'Zone')}
          {v2('acces_chantier', 'Accès chantier')}
          {v2('nature_sol', 'Nature du sol')}
          {v2('distance_depot_materiaux_km', 'Distance d’approvisionnement (km)')}
        </div>
        {errors.mur_soutenement_m2 && (
          <Link
            className="text-accent mt-3 inline-block text-sm font-semibold underline"
            to={`/simulation/ia?${v2QueryString(values, plan.name)}`}
          >
            Préciser le soutènement dans la simulation détaillée
          </Link>
        )}
      </Section>

      <Section number="03" title="Composition de la maison">
        <div className="grid gap-5 md:grid-cols-2">
          <RangeField
            catalog={catalog}
            field="nb_chambres"
            uniform={!totalFields.includes('nb_chambres')}
            label="Chambres"
            values={values}
            errors={errors}
            onChange={onChange}
          />
          <RangeField
            catalog={catalog}
            field="nb_sdb_wc"
            uniform={!totalFields.includes('nb_sdb_wc')}
            label="Salles d’eau et WC"
            values={values}
            errors={errors}
            onChange={onChange}
          />
        </div>
      </Section>

      <Section number="04" title="Calendrier du chantier">
        <StartMonthPicker
          values={values}
          onChange={(next) => onChange(next, 'annee')}
          error={errors.annee ?? errors.mois_demarrage}
        />
      </Section>
    </div>
  )
}
