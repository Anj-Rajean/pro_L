import { cn } from '@/lib/cn'
import { formatDate, today as todayIso } from '@/lib/format'

import { formatPercent } from '../business/labels'
import type { ProjectDetail } from '../business/types'
import { dayOf } from '../planning/model'

/** Planning réduit, en lecture seule : une barre par étape, sur la durée du projet. */
export function StageTimeline({ project }: { project: ProjectDetail }) {
  const stages = project.stages.map((stage) => ({ stage, start: stage.start_date, end: stage.end_date }))
  const first = stages.flatMap((s) => s.start ?? []).sort()[0]
  const last = stages
    .flatMap((s) => s.end ?? [])
    .sort()
    .reverse()[0]
  const origin = first ? dayOf(first) : 0
  const span = first && last ? dayOf(last) - origin + 1 : 1
  const at = (day: number) => `${((day - origin) / span) * 100}%`
  const today = dayOf(todayIso())
  return (
    <ul className="flex flex-col gap-5">
      {stages.map(({ stage, start, end }) => (
        <li key={stage.id} className="flex flex-col gap-2">
          <div className="text-body flex flex-wrap justify-between gap-x-3">
            <span
              className={cn(
                'min-w-0 font-medium wrap-anywhere',
                stage.name === project.current_stage && 'text-label font-semibold',
              )}
            >
              {stage.name === project.current_stage && (
                <span aria-hidden="true" className="current-dot mr-2 align-middle" />
              )}
              {stage.name}
              {stage.name === project.current_stage ? (
                <span className="text-label-2 text-footnote font-normal"> · étape actuelle</span>
              ) : null}
            </span>
            <span className="text-footnote text-label-2 tabular-nums">
              {start && end ? `${formatDate(start)} → ${formatDate(end)}` : 'Non datée'}
              {(start && end) || stage.progress > 0 ? ` · ${formatPercent(stage.progress)}` : null}
            </span>
          </div>
          {start && end ? (
            <div aria-hidden="true" className="bg-fill relative h-1.5 overflow-hidden rounded-full">
              <div
                className="bg-accent/25 absolute inset-y-0 min-w-1.5 overflow-hidden rounded-full"
                style={{
                  left: at(dayOf(start)),
                  width: `${((dayOf(end) - dayOf(start) + 1) / span) * 100}%`,
                }}
              >
                <div className="bg-accent h-full" style={{ width: `${stage.progress}%` }} />
              </div>
              {first && today >= origin && today <= origin + span ? (
                <div
                  className="bg-label ring-surface absolute inset-y-0 w-px ring-1"
                  style={{ left: at(today) }}
                />
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
