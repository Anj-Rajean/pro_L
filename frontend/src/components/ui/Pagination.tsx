import { ChevronLeft, ChevronRight } from 'lucide-react'

import { Button } from './Button'

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 py-3">
      <p className="text-footnote text-label-3" aria-live="polite">
        {total === 0 ? 'Aucun résultat' : `${from}–${to} sur ${total}`}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Page précédente"
          icon={<ChevronLeft className="size-4" aria-hidden="true" />}
        />
        <span className="text-footnote text-label-2 tabular-nums">
          Page {page} / {pages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pages}
          aria-label="Page suivante"
          icon={<ChevronRight className="size-4" aria-hidden="true" />}
        />
      </div>
    </nav>
  )
}
