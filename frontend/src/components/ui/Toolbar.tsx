import { Search } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from './Button'
import { EmptyState } from './States'

/** Barre d'outils d'une liste : recherche à gauche, filtres et affichage à la suite. */
export function Toolbar({
  search,
  onSearch,
  placeholder,
  children,
}: {
  search: string
  onSearch: (value: string) => void
  placeholder: string
  children?: ReactNode
}) {
  return (
    <div role="search" className="flex flex-wrap items-center gap-3">
      <label className="relative min-w-56 flex-1 max-sm:basis-full">
        <span className="sr-only">{placeholder}</span>
        <Search
          aria-hidden="true"
          className="text-label-3 pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <input
          type="search"
          value={search}
          placeholder={placeholder}
          onChange={(e) => onSearch(e.target.value)}
          className="border-control bg-surface text-body hover:border-label-3 focus:border-accent focus:ring-accent-soft h-10 w-full rounded-full border pr-4 pl-9 transition-[border-color,box-shadow] duration-150 focus:ring-2 focus:outline-none max-md:h-11"
        />
      </label>
      {children}
    </div>
  )
}

/** Liste déroulante compacte, au libellé lu par les lecteurs d'écran. */
export function ToolbarSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="border-control bg-surface text-body hover:border-label-3 focus:border-accent focus:ring-accent-soft h-10 max-w-full rounded-full border px-3.5 transition-[border-color,box-shadow] duration-150 focus:ring-2 focus:outline-none max-md:h-11 max-sm:flex-1"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function NoMatch({ onReset }: { onReset: () => void }) {
  return (
    <EmptyState
      title="Aucun résultat"
      description="Aucun élément ne correspond à la recherche ou aux filtres."
      action={
        <Button variant="secondary" onClick={onReset}>
          Réinitialiser les filtres
        </Button>
      }
    />
  )
}
