import { useRef } from 'react'

import { Badge } from '@/components/ui/Badge'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { gsap, prefersReducedMotion, useGSAP } from '@/lib/motion'

import { formatNumber } from '../business/labels'
import { useCriticalPath } from '../business/queries'
import type { CriticalPath, ProjectDetail } from '../business/types'

function Gantt({ path, total }: { path: CriticalPath; total: number }) {
  const ref = useRef<HTMLOListElement>(null)
  useGSAP(
    () => {
      if (prefersReducedMotion()) return
      gsap.from('[data-bar]', {
        scaleX: 0,
        transformOrigin: 'left',
        duration: 0.6,
        ease: 'power2.out',
        stagger: { amount: 0.6 },
        clearProps: 'transform',
      })
    },
    { scope: ref },
  )
  const percent = (days: number) => (total > 0 ? (days / total) * 100 : 0)
  return (
    <ol ref={ref} className="flex flex-col gap-3" aria-label="Diagramme de Gantt">
      {path.tasks.map((t) => (
        <li key={t.id} className="grid gap-x-4 gap-y-1 md:grid-cols-[16rem_1fr] md:items-center">
          <div className="min-w-0">
            <p className="text-body flex flex-wrap items-center gap-2 font-semibold">
              {t.name}
              {t.critical ? <Badge tone="danger">Critique</Badge> : null}
            </p>
            <p className="text-footnote text-label-2">
              {t.duration_days === 0 ? 'Jalon' : `${formatNumber(t.duration_days)} j`}
              {t.start_date ? ` · ${formatDate(t.start_date)} → ${formatDate(t.end_date)}` : ''}
              {t.critical ? '' : ` · marge ${formatNumber(t.total_float)} j`}
            </p>
          </div>
          <div className="bg-fill relative h-4 rounded-full" aria-hidden="true">
            <div
              data-bar
              className={cn('absolute h-full min-w-1.5 rounded-full', t.critical ? 'bg-danger' : 'bg-accent')}
              style={{
                left: `min(${percent(t.early_start)}%, calc(100% - 0.375rem))`,
                width: `${percent(t.duration_days)}%`,
              }}
            />
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Chemin critique (CPM) : calculé par le serveur sur les seules durées validées par l'ingénieur. */
export function CriticalPathSection({ project }: { project: ProjectDetail }) {
  const query = useCriticalPath(project.id, project.tasks.length > 0)
  if (project.tasks.length === 0 || query.isPending) return null
  const path = query.data
  return (
    <SettingsSection
      padded
      title="Chemin critique"
      description="Un retard sur une tâche critique retarde la fin du chantier. Jours ouvrés, hors week-ends et jours fériés."
    >
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !path || path.total_days === null ? (
        <Alert tone="info" title="Durées à compléter">
          {`Sans durée en jours ouvrés : ${path?.missing.slice(0, 5).join(', ') ?? ''}${
            (path?.missing.length ?? 0) > 5 ? `… (${path?.missing.length} tâches)` : '.'
          }`}
        </Alert>
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-body">
            Durée minimale : <strong>{formatNumber(path.total_days)} jours ouvrés</strong>
            {path.end_date ? `, fin au plus tôt le ${formatDate(path.end_date)}.` : '.'}
          </p>
          <Gantt path={path} total={path.total_days} />
        </div>
      )}
    </SettingsSection>
  )
}
