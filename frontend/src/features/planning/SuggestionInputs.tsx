import { useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

export type SuggestionInput = {
  name: string
  label: string
  unit: string
  maximum: number
  whole: boolean
  initial: number | null
  hint?: string | null
}

/** Saisie facultative sous une proposition : le calcul de l’ingénieur remplace celui du modèle. */
export function SuggestionInputs({
  open: openLabel,
  reset,
  fields,
  active,
  startOpen = active,
  onChange,
}: {
  open: string
  /** Absent : rien à annuler, la saisie reste ouverte. */
  reset?: string
  fields: SuggestionInput[]
  active: boolean
  startOpen?: boolean
  onChange: (values: Record<string, number> | null) => void
}) {
  const [open, setOpen] = useState(startOpen)
  const [error, setError] = useState<{ name: string; message: string } | null>(null)
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((field) => [field.name, field.initial == null ? '' : String(field.initial)]),
    ),
  )
  if (!open)
    return (
      <button
        type="button"
        className="text-accent justify-self-start py-2 font-medium"
        onClick={() => setOpen(true)}
      >
        {openLabel}
      </button>
    )
  const calculate = () => {
    const result: Record<string, number> = {}
    for (const field of fields) {
      const text = values[field.name]?.trim()
      if (!text) continue
      const value = Number(text)
      const message =
        !(value > 0) || value > field.maximum
          ? `Valeur positive, ${field.maximum.toLocaleString('fr-FR')} au maximum.`
          : field.whole && !Number.isInteger(value)
            ? 'Nombre entier.'
            : null
      if (message) return setError({ name: field.name, message })
      result[field.name] = value
    }
    const first = fields[0]
    if (!Object.keys(result).length && first)
      return setError({ name: first.name, message: 'Indiquez cette valeur.' })
    setError(null)
    onChange(result)
  }
  // Entrée lance ce calcul, jamais l’enregistrement de la tâche.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    calculate()
  }
  return (
    <div role="group" aria-label={openLabel} className="mt-1 grid gap-3">
      <div className="grid gap-3">
        {fields.map((field) => (
          <Input
            key={field.name}
            label={field.unit ? `${field.label} (${field.unit})` : field.label}
            hint={field.hint}
            type="number"
            inputMode={field.whole ? 'numeric' : 'decimal'}
            min={0}
            step={field.whole ? 1 : 'any'}
            value={values[field.name] ?? ''}
            error={error?.name === field.name ? error.message : undefined}
            onKeyDown={onKeyDown}
            onChange={(event) => {
              const { value } = event.target
              setError(null)
              setValues((current) => ({ ...current, [field.name]: value }))
            }}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4">
        <Button type="button" size="sm" variant="secondary" onClick={calculate}>
          Calculer
        </Button>
        {active && reset && (
          <button
            type="button"
            className="py-2 font-medium"
            onClick={() => {
              setOpen(false)
              onChange(null)
            }}
          >
            {reset}
          </button>
        )}
      </div>
    </div>
  )
}
