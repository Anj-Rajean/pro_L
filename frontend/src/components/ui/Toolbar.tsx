import { Search } from 'lucide-react'
import type { InputHTMLAttributes, ReactNode } from 'react'

import { cn } from '@/lib/cn'

import { Button } from './Button'
import { controlClass } from './Field'
import { SelectControl } from './Select'
import { EmptyState } from './States'

/** Champ de recherche, identique dans les listes, les devis et la recherche globale. */
export function SearchInput({
  label,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string }) {
  return (
    <label className={cn('relative block min-w-0', className)}>
      <span className="sr-only">{label}</span>
      <Search
        aria-hidden="true"
        className="text-label-3 pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <input type="search" placeholder={label} {...rest} className={cn(controlClass, 'pl-9')} />
    </label>
  )
}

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
      <SearchInput
        label={placeholder}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        className="min-w-56 flex-1 max-sm:basis-full"
      />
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
    <SelectControl
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="max-w-full max-sm:flex-1"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </SelectControl>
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
