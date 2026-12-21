import { ClipboardList, FileText, HardHat } from 'lucide-react'
import { Link } from 'react-router'

import { cn } from '@/lib/cn'
import { formatDateTime, formatRelative } from '@/lib/format'

import { useOpenNotification, type AppNotification } from './queries'

const ICONS = {
  demand_updates: ClipboardList,
  quote_updates: FileText,
  project_updates: HardHat,
  account_updates: ClipboardList,
}

export function NotificationItem({
  item,
  onOpen,
  compact = false,
}: {
  item: AppNotification
  onOpen?: () => void
  compact?: boolean
}) {
  const open = useOpenNotification()
  const Icon = ICONS[item.topic]
  const unread = !item.read_at
  return (
    <Link
      to={item.path}
      onClick={() => {
        open(item)
        onOpen?.()
      }}
      className={cn('hover:bg-fill flex items-start gap-3 px-3 py-3', compact ? 'rounded-2xl' : 'sm:px-5')}
    >
      <span
        className={cn(
          'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full',
          unread ? 'bg-accent-soft text-accent' : 'bg-fill text-label-2',
        )}
      >
        <Icon className="size-4.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('text-body block', unread && 'font-semibold')}>
          {unread ? <span className="sr-only">Non lue : </span> : null}
          {item.title}
        </span>
        <span className={cn('text-footnote text-label-2 break-words', compact ? 'line-clamp-2' : 'block')}>
          {item.body}
        </span>
        <time
          dateTime={item.created_at}
          title={formatDateTime(item.created_at)}
          className="text-caption text-label-2 mt-1 block"
        >
          {formatRelative(item.created_at)}
        </time>
      </span>
      {unread ? <span aria-hidden="true" className="bg-accent mt-2 size-2 shrink-0 rounded-full" /> : null}
    </Link>
  )
}
