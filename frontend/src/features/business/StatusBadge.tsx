import { Badge } from '@/components/ui/Badge'

import { statusOf, type StatusDef } from './labels'

export function StatusBadge({ map, status }: { map: Record<string, StatusDef>; status: string }) {
  const def = statusOf(map, status)
  return <Badge tone={def.tone}>{def.label}</Badge>
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="bg-fill h-2 w-full overflow-hidden rounded-full"
    >
      <div
        className="bg-accent h-full rounded-full transition-[width] duration-500"
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}
