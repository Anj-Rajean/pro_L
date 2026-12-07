import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

import { Skeleton } from './Skeleton'

export interface Column<T> {
  key: string
  header: string
  cell: (row: T) => ReactNode
  sortable?: boolean
  className?: string
  /** Masquée sous ce point de rupture pour garder une table lisible sur mobile. */
  hideBelow?: 'sm' | 'md' | 'lg'
}

export interface SortState {
  key: string
  order: 'asc' | 'desc'
}

const hide = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' }

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading,
  sort,
  onSortChange,
  empty,
  onRowClick,
}: {
  caption: string
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string
  loading?: boolean
  sort?: SortState
  onSortChange?: (sort: SortState) => void
  empty?: ReactNode
  onRowClick?: (row: T) => void
}) {
  return (
    <div className="rounded-card border-separator bg-surface shadow-card relative overflow-x-auto border">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-separator border-b">
            {columns.map((column) => {
              const active = sort?.key === column.key
              const ariaSort = active
                ? sort.order === 'asc'
                  ? 'ascending'
                  : 'descending'
                : column.sortable
                  ? 'none'
                  : undefined
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={cn(
                    'text-caption text-label-3 px-4 py-3 font-semibold tracking-wide whitespace-nowrap uppercase max-sm:px-3',
                    column.hideBelow && hide[column.hideBelow],
                    column.className,
                  )}
                >
                  {column.sortable && onSortChange ? (
                    <button
                      type="button"
                      className="hover:text-label -my-3 inline-flex items-center gap-1 py-3 uppercase"
                      onClick={() =>
                        onSortChange({
                          key: column.key,
                          order: active && sort.order === 'asc' ? 'desc' : 'asc',
                        })
                      }
                    >
                      {column.header}
                      {active ? (
                        sort.order === 'asc' ? (
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3.5 opacity-50" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 5 }, (_, i) => (
                <tr key={i} className="border-separator border-b last:border-0">
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn('px-4 py-3.5', column.hideBelow && hide[column.hideBelow])}
                    >
                      <Skeleton className="h-4 w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            : rows?.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={cn(
                    'border-separator border-b last:border-0',
                    onRowClick && 'hover:bg-fill/60 cursor-pointer transition-colors',
                  )}
                  onClick={
                    onRowClick
                      ? (event) => {
                          // Un lien ou un bouton de la ligne agit seul : sinon la page s'ouvrirait deux fois.
                          if (!(event.target as Element).closest('a, button, input')) onRowClick(row)
                        }
                      : undefined
                  }
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn(
                        'text-body px-4 py-3 align-middle max-sm:px-3',
                        column.hideBelow && hide[column.hideBelow],
                        column.className,
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      {!loading && rows?.length === 0 ? <div className="border-separator border-t">{empty}</div> : null}
    </div>
  )
}
