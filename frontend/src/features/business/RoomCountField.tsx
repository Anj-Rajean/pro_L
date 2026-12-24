import type { Ref } from 'react'

import { Field, controlClass } from '@/components/ui/Field'

import { roomCalculation, type RoomUnit } from './labels'

type Props = {
  label: string
  unit: RoomUnit
  total: string
  levels: number
  uniform: boolean
  bounds: { min: number; max: number; unavailable: boolean }
  hint?: string | undefined
  error?: string | undefined
  name?: string
  inputRef?: Ref<HTMLInputElement>
  onChange: (total: string) => void
}

/** Les formulaires et l’API conservent le total, même lors d’une saisie par niveau. */
export function RoomCountField({
  label,
  unit,
  total,
  levels,
  uniform,
  bounds,
  error,
  hint,
  name,
  inputRef,
  onChange,
}: Props) {
  const factor = uniform ? levels : 1
  const min = Math.ceil(bounds.min / factor)
  const max = Math.max(min, Math.floor(bounds.max / factor))
  const unavailable = bounds.unavailable || bounds.max < min * factor
  const raw = total && uniform ? String(Number(total) / levels) : total
  const parsed = Number(raw)
  const update = (value: string) => {
    if (!Number.isInteger(Number(value))) return
    onChange(value ? String(Number(value) * factor) : '')
  }
  return (
    <div className="min-w-0">
      <Field label={label + (uniform ? ' par niveau' : ' au total')} error={error} hint={hint} required>
        {(props) => (
          <input
            {...props}
            name={name}
            ref={inputRef}
            className={controlClass + ' font-semibold tabular-nums'}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            value={raw}
            onChange={(e) => update(e.target.value)}
          />
        )}
      </Field>
      {uniform && parsed > 0 && !error && !unavailable && (
        <p
          className="bg-accent-soft text-accent text-footnote mt-3 rounded-xl px-3 py-2 font-semibold tabular-nums"
          aria-live="polite"
        >
          {roomCalculation(Number(total), levels, unit)}
        </p>
      )}
      {unavailable ? (
        <p className="text-footnote text-label-2 mt-2">
          Ajustez la surface ou la composition pour réactiver le curseur.
        </p>
      ) : (
        <>
          <input
            aria-label={'Ajuster ' + label.toLowerCase()}
            className="mt-3 w-full cursor-pointer accent-[var(--c-accent)]"
            type="range"
            min={min}
            max={max}
            step={1}
            value={Math.min(max, Math.max(min, parsed))}
            onChange={(e) => update(e.target.value)}
          />
          <div className="text-label-3 flex justify-between text-xs tabular-nums">
            <span>{min}</span>
            <span>{max}</span>
          </div>
        </>
      )}
    </div>
  )
}
