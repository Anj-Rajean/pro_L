import type { ReactNode } from 'react'

import { formatDateTime } from '@/lib/format'

export interface TimelineItem {
  id: string
  title: string
  detail?: ReactNode
  author?: string | null
  at: string
}

/** Chronologie d'événements, dans l'ordre fourni. */
export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="border-separator ml-1.5 flex flex-col gap-5 border-l pl-5">
      {items.map((item) => (
        <li key={item.id} className="relative">
          <span
            aria-hidden="true"
            className="bg-accent ring-surface absolute top-1.5 -left-[1.5625rem] size-2.5 rounded-full ring-4"
          />
          <p className="text-body font-semibold break-words">{item.title}</p>
          {item.detail ? <p className="text-body text-label-2 break-words">{item.detail}</p> : null}
          <p className="text-footnote text-label-3">
            <time dateTime={item.at}>{formatDateTime(item.at)}</time>
            {item.author ? ` · ${item.author}` : ''}
          </p>
        </li>
      ))}
    </ol>
  )
}
