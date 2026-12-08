import type { ReactNode } from 'react'

/** Liste libellé / valeur en colonnes. */
export function FactList({ facts }: { facts: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-footnote text-label-2">{label}</dt>
          <dd className="text-body break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
