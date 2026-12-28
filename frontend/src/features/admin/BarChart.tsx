import { useId, useState } from 'react'

import { cn } from '@/lib/cn'

export interface BarDatum {
  label: string
  /** Libellé long pour l'infobulle et le tableau (ex. date complète). */
  fullLabel?: string
  value: number
}

/**
 * Histogramme à une seule série (couleur d'accent), barres fines arrondies côté données,
 * infobulle au survol/focus et tableau équivalent pour les lecteurs d'écran.
 */
export function BarChart({
  title,
  data,
  unit,
  height = 160,
}: {
  title: string
  data: BarDatum[]
  unit: string
  height?: number
}) {
  const [active, setActive] = useState<number | null>(null)
  const id = useId()
  const max = Math.max(1, ...data.map((d) => d.value))
  const ticks = [0, Math.ceil(max / 2), max]
  const current = active !== null ? data[active] : undefined
  return (
    <figure className="flex flex-col gap-3" aria-labelledby={`${id}-t`}>
      <figcaption id={`${id}-t`} className="flex items-baseline justify-between gap-2">
        <span className="text-headline font-semibold">{title}</span>
        <span className="text-footnote text-label-3 tabular-nums" aria-live="polite">
          {current
            ? `${current.fullLabel ?? current.label} : ${current.value} ${unit}`
            : `max. ${max} ${unit}`}
        </span>
      </figcaption>
      <div className="flex gap-2" aria-hidden="true">
        <div
          className="text-caption text-label-3 flex flex-col justify-between text-right tabular-nums"
          style={{ height }}
        >
          {[...ticks].reverse().map((t) => (
            <span key={t} className="leading-none">
              {t}
            </span>
          ))}
        </div>
        <div className="relative flex-1">
          <div className="absolute inset-0 flex flex-col justify-between">
            {ticks.map((t) => (
              <span key={t} className="border-separator border-t" />
            ))}
          </div>
          <div
            className="relative flex items-end gap-0.5"
            style={{ height }}
            onMouseLeave={() => setActive(null)}
          >
            {data.map((d, i) => (
              <div
                key={d.label + String(i)}
                className="group flex h-full flex-1 cursor-default items-end justify-center"
                onMouseEnter={() => setActive(i)}
              >
                <span
                  className={cn(
                    'block w-full max-w-4 rounded-t-sm transition-colors',
                    active === i ? 'bg-helmet ring-label ring-1' : 'bg-accent',
                  )}
                  style={{ height: d.value === 0 ? 0 : `max(2px, ${(d.value / max) * 100}%)` }}
                />
              </div>
            ))}
          </div>
          <div className="text-caption text-label-3 mt-1.5 flex justify-between">
            <span>{data[0]?.label}</span>
            <span>{data.at(-1)?.label}</span>
          </div>
        </div>
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.label + String(i)}>
                <th scope="row">{d.fullLabel ?? d.label}</th>
                <td>{d.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

/** Répartition horizontale à une seule série, valeurs étiquetées directement. */
export function HBarList({
  title,
  data,
}: {
  title: string
  data: { key: string; label: string; count: number }[]
}) {
  const max = Math.max(1, ...data.map((d) => d.count))
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-headline font-semibold">{title}</h2>
      <dl className="flex flex-col gap-2.5">
        {data.map((d) => (
          <div
            key={d.key}
            className="grid grid-cols-[minmax(4rem,7rem)_minmax(2rem,1fr)_3rem] items-center gap-3"
          >
            <dt className="text-footnote text-label-2 truncate">{d.label}</dt>
            <div className="bg-fill h-2.5 rounded-sm" aria-hidden="true">
              <div className="bg-accent h-2.5 rounded-sm" style={{ width: `${(d.count / max) * 100}%` }} />
            </div>
            <dd className="text-footnote text-right font-semibold tabular-nums">{d.count}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
