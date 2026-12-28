import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

import { firstOfMonth, monthLabel, shortDay, weekday, type Row, type ViewProps } from './model'

const WEEKDAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.']
const LANES = 5

type Dated = Row & { start: number; end: number }

/** Place les tâches d'une semaine sur des lignes sans chevauchement. */
function lanesOf(rows: Dated[], monday: number): { row: Dated; lane: number; from: number; to: number }[] {
  const free: number[] = []
  return rows
    .filter((r) => r.start <= monday + 6 && r.end >= monday)
    .map((row) => {
      const from = Math.max(row.start, monday)
      const to = Math.min(row.end, monday + 6)
      let lane = free.findIndex((busyUntil) => busyUntil < from)
      if (lane === -1) lane = free.length
      free[lane] = to
      return { row, lane, from: from - monday, to: to - monday }
    })
}

export function CalendarView({ rows, today, onOpen }: ViewProps) {
  const dated = rows
    .filter((r): r is Dated => r.unit && r.start !== null && r.end !== null)
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const begin = dated.length ? Math.min(...dated.map((r) => r.start)) : today
  const end = dated.length ? Math.max(...dated.map((r) => r.end)) : today
  const [cursor, setCursor] = useState(today >= begin && today <= end ? today : begin)
  const [weekly, setWeekly] = useState(false)
  const month = weekly ? cursor - weekday(cursor) : firstOfMonth(cursor)
  const [expanded, setExpanded] = useState<number | null>(null)
  const next = weekly ? month + 7 : firstOfMonth(month, 1)
  const weeks: number[] = []
  for (let monday = month - weekday(month); monday < next; monday += 7) weeks.push(monday)
  const inMonth = dated.filter((r) => r.start < next && r.end >= month)
  const undated = rows.filter((r) => r.unit && r.start === null).length

  const tone = (row: Row) =>
    row.task.status === 'terminee'
      ? 'bg-success-soft text-success'
      : row.isCritical
        ? 'bg-warning-soft text-warning'
        : 'bg-accent-soft text-accent-hover'
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title3 font-semibold first-letter:uppercase" aria-live="polite">
          {weekly ? shortDay(month) + ' → ' + shortDay(month + 6) : monthLabel(month)}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" aria-pressed={weekly} onClick={() => setWeekly(!weekly)}>
            {weekly ? 'Vue mensuelle' : 'Vue hebdomadaire'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={weekly ? 'Semaine précédente' : 'Mois précédent'}
            icon={<ChevronLeft className="size-4" aria-hidden="true" />}
            onClick={() => setCursor(weekly ? month - 7 : firstOfMonth(month, -1))}
          />
          <Button variant="secondary" size="sm" onClick={() => setCursor(today)}>
            Aujourd’hui
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={weekly ? 'Semaine suivante' : 'Mois suivant'}
            icon={<ChevronRight className="size-4" aria-hidden="true" />}
            onClick={() => setCursor(next)}
          />
        </div>
      </div>
      {undated ? (
        <p className="text-footnote text-label-2">Sans date, donc absentes ici : {undated}.</p>
      ) : null}

      {/* Petit écran : liste du mois, plus lisible qu'une grille de sept colonnes. */}
      <ul className="rounded-card border-separator bg-surface divide-separator divide-y border md:hidden">
        {inMonth.length ? (
          inMonth.map((row) => (
            <li key={row.task.id}>
              <button type="button" onClick={() => onOpen(row.task)} className="w-full px-4 py-3 text-left">
                <span className="text-body block font-semibold">{row.task.name}</span>
                <span className="text-footnote text-label-2">
                  {shortDay(row.start)} → {shortDay(row.end)}
                </span>
              </button>
            </li>
          ))
        ) : (
          <li className="text-body text-label-2 px-4 py-3">
            {weekly ? 'Aucune tâche cette semaine.' : 'Aucune tâche ce mois-ci.'}
          </li>
        )}
      </ul>

      <div className="rounded-card border-separator bg-surface shadow-card overflow-hidden border max-md:hidden">
        <div
          aria-hidden="true"
          className="text-footnote text-label-2 border-separator grid grid-cols-7 border-b"
        >
          {WEEKDAYS.map((d) => (
            <div key={d} className="px-2 py-2 font-medium">
              {d}
            </div>
          ))}
        </div>
        {weeks.map((monday) => {
          const items = lanesOf(dated, monday)
          const limit = expanded === monday ? Infinity : LANES
          const more = items.filter((i) => i.lane >= limit).length
          return (
            <section
              key={monday}
              aria-label={`Semaine du ${shortDay(monday)}`}
              className="border-separator relative min-h-28 border-b pb-2 last:border-0"
            >
              <div aria-hidden="true" className="absolute inset-0 grid grid-cols-7">
                {WEEKDAYS.map((d, i) => (
                  <div
                    key={d}
                    className={cn('border-separator border-l first:border-l-0', i > 4 && 'bg-fill/50')}
                  />
                ))}
              </div>
              <div className="relative grid grid-cols-7">
                {WEEKDAYS.map((d, i) => {
                  const day = monday + i
                  return (
                    <div key={d} className="px-1.5 py-1.5">
                      <time
                        className={cn(
                          'text-footnote flex size-6 items-center justify-center rounded-full tabular-nums',
                          day === today && 'bg-fill text-label relative font-bold',
                          day !== today && (day < month || day >= next) && 'text-label-3',
                        )}
                        aria-current={day === today ? 'date' : undefined}
                      >
                        {new Date(day * 86_400_000).getUTCDate()}
                        {day === today && (
                          <span aria-hidden="true" className="current-dot absolute top-0 -right-0.5" />
                        )}
                      </time>
                    </div>
                  )
                })}
              </div>
              <ul className="relative grid grid-cols-7 gap-y-1">
                {items
                  .filter((i) => i.lane < limit)
                  .map(({ row, lane, from, to }) => (
                    <li
                      key={row.task.id}
                      className="min-w-0 px-1"
                      style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: lane + 1 }}
                    >
                      <button
                        type="button"
                        onClick={() => onOpen(row.task)}
                        title={`${row.task.name} : ${shortDay(row.start)} → ${shortDay(row.end)}`}
                        className={cn(
                          'text-caption block min-h-6 w-full truncate rounded-md px-2 py-1 text-left font-semibold hover:underline',
                          tone(row),
                        )}
                      >
                        {row.task.name}
                      </button>
                    </li>
                  ))}
              </ul>
              {more || expanded === monday ? (
                <Button
                  variant="plain"
                  size="sm"
                  className="relative mt-1"
                  onClick={() => setExpanded(expanded === monday ? null : monday)}
                >
                  {more ? `${more} de plus` : 'Réduire'}
                </Button>
              ) : null}
            </section>
          )
        })}
      </div>
    </div>
  )
}
