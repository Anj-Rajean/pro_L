import type { ReactNode } from 'react'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'

import { V2_FLAGS, V2_INTEGERS, V2_OVERRIDES, type V2Values } from './aiDetails'
import { toOptions, type AiCatalog } from './types'
import { StartMonthPicker } from './StartMonthPicker'

const YES_NO = [
  { value: '0', label: 'Non' },
  { value: '1', label: 'Oui' },
]
// Le formulaire classique a déjà un champ « Toiture » : la précision porte un autre libellé.
const OVERRIDE_LABELS: Record<string, string> = {
  materiau_mur_principal: 'Matériau des murs',
  type_toiture: 'Toiture précise',
}
const formatBound = (n: number) => String(n).replace('.', ',')

/** Un champ d'une variable des modèles v2 : liste, oui / non ou nombre borné au domaine d'entraînement. */
export function V2Field({
  catalog,
  field,
  values,
  onChange,
  placeholder,
  label: givenLabel,
  error,
}: {
  catalog: AiCatalog
  field: string
  values: V2Values
  onChange: (next: V2Values) => void
  /** Donné pour une précision facultative (valeur vide autorisée). */
  placeholder?: string
  label?: string
  error?: string | undefined
}) {
  const label = givenLabel ?? catalog.v2_labels[field] ?? field
  const value = values[field] ?? ''
  const set = (e: { target: { value: string } }) => onChange({ ...values, [field]: e.target.value })
  if (field === 'region') {
    return (
      <Select
        label={label}
        required
        options={catalog.regions.map((r) => ({ value: r, label: r }))}
        value={value}
        onChange={set}
        error={error}
      />
    )
  }
  if (field === 'annee') return <StartMonthPicker values={values} onChange={onChange} error={error} />
  if (field === 'mois_demarrage') return null
  if (V2_FLAGS.includes(field)) {
    return <Select label={label} options={YES_NO} value={value} onChange={set} error={error} />
  }
  const choices = catalog.v2_choices[field]
  if (choices) {
    return (
      <Select
        label={label}
        required={placeholder === undefined}
        {...(placeholder === undefined ? {} : { placeholder })}
        options={toOptions(choices)}
        value={value}
        onChange={set}
        error={error}
      />
    )
  }
  const bounds = catalog.v2_bounds[field]
  const integer = V2_INTEGERS.includes(field)
  return (
    <Input
      label={label}
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      required
      min={bounds?.[0]}
      max={bounds?.[1]}
      step={field === 'hauteur_sous_plafond_m' ? '0.05' : integer ? '1' : 'any'}
      value={value}
      onChange={set}
      error={error}
      hint={bounds ? `De ${formatBound(bounds[0])} à ${formatBound(bounds[1])}.` : undefined}
    />
  )
}

/** Groupe de champs v2 d'une section, partagé par la simulation classique et la simulation avancée. */
export function V2FieldSection({
  title,
  fields,
  catalog,
  values,
  onChange,
  errors = {},
  children,
}: {
  title: string
  /** Champs placés avant ceux du catalogue. */
  children?: ReactNode
  fields: string[]
  catalog: AiCatalog
  values: V2Values
  onChange: (next: V2Values, field?: string) => void
  errors?: Record<string, string>
}) {
  return (
    <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <legend className="text-headline mb-3 font-semibold">{title}</legend>
      {children}
      {fields.map((field) => (
        <V2Field
          key={field}
          catalog={catalog}
          field={field}
          values={values}
          onChange={(next) => onChange(next, field)}
          error={errors[field]}
        />
      ))}
    </fieldset>
  )
}

/** « Détails du projet » des formulaires d’estimation : préremplis, modifiables, jamais bloquants. */
export function AiDetailsFields({
  catalog,
  values,
  onChange,
  errors = {},
  open,
  onToggle,
}: {
  catalog: AiCatalog
  values: V2Values
  onChange: (next: V2Values) => void
  errors?: Record<string, string>
  /** Ouverte d'office quand un détail est en erreur. */
  open: boolean
  onToggle: (open: boolean) => void
}) {
  return (
    <details
      className="border-separator border-t pt-5"
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
    >
      <summary className="text-headline cursor-pointer font-semibold">Détails du projet</summary>
      <p className="text-footnote text-label-2 mt-2">
        Ils viennent d’une maison type. Changez ceux que vous connaissez.
      </p>
      <div className="mt-4 grid gap-5 sm:grid-cols-3">
        {Object.keys(values).map((field) => (
          <V2Field
            key={field}
            catalog={catalog}
            field={field}
            values={values}
            onChange={onChange}
            error={errors[field]}
            {...(V2_OVERRIDES.includes(field)
              ? { placeholder: 'Selon le type choisi', label: OVERRIDE_LABELS[field] ?? field }
              : {})}
          />
        ))}
      </div>
    </details>
  )
}
