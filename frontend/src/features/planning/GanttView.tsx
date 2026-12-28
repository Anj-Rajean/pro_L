import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'

import { cn } from '@/lib/cn'

import { Segmented } from '@/components/ui/Segmented'
import {
  dayOf,
  firstOfMonth,
  monthLabel,
  shortDay,
  stepDay,
  weekday,
  type Row,
  type ViewProps,
} from './model'
import { useSchedule } from './useSchedule'

const ROW = 44
const HEADER = 52
const ZOOMS = { jour: 30, semaine: 13, mois: 5 } as const
type Zoom = keyof typeof ZOOMS

interface Drag {
  id: string
  mode: 'move' | 'resize'
  x: number
  days: number
}

type Line =
  { key: string; y: number; row: Row } | { key: string; y: number; stage: Row['stage']; rows: Row[] }

/**
 * Diagramme de Gantt sur les dates du planning. Une barre se déplace à la souris ou avec les
 * flèches du clavier ; sur écran tactile, le toucher ouvre la fiche et le glissement fait défiler.
 */
/** `--i` : rang de la ligne, pour les présentations qui animent le diagramme (accueil). */
const lineStyle = (y: number) => ({ height: ROW, '--i': y }) as CSSProperties

export function GanttView({
  project,
  rows,
  today,
  onOpen,
  fromStart,
  initial,
  selectedId,
}: ViewProps & { initial?: Row[] }) {
  const [zoom, setZoom] = useState<Zoom>('semaine')
  const [drag, setDrag] = useState<Drag | null>(null)
  const [watched, setWatched] = useState<string | null>(null)
  const dragged = useRef(false)
  const scroller = useRef<HTMLDivElement>(null)
  const schedule = useSchedule(project.id)

  const lines: Line[] = []
  for (const stage of project.stages) {
    const own = rows.filter((r) => r.stage.id === stage.id)
    if (!own.length) continue
    lines.push({ key: stage.id, y: lines.length, stage, rows: own })
    for (const row of own) lines.push({ key: row.task.id, y: lines.length, row })
  }
  const range = initial ? [...initial, ...rows] : rows
  const baseline = new Map(initial?.map((r) => [r.task.id, r]))
  // Référence figée au démarrage : elle ne montre un écart qu'une fois les travaux commencés.
  const reference = (row: Row) => {
    const { baseline_start: from, baseline_end: to, has_children, archive_reason } = row.task
    if (initial || !project.actual_start_date || has_children || archive_reason || !from || !to) return null
    return { start: dayOf(from), end: dayOf(to) }
  }
  const references = rows.flatMap((r) => reference(r) ?? [])
  const starts = [...range.flatMap((r) => r.start ?? []), ...references.map((r) => r.start)]
  const ends = [...range.flatMap((r) => r.end ?? []), ...references.map((r) => r.end)]
  const planned = starts.length > 0
  const running = project.status === 'en_cours' || project.status === 'suspendu'
  const first = (planned ? Math.min(...starts, running ? today : Infinity) : today) - 3
  const last = (planned ? Math.max(...ends, running ? today : -Infinity) : today) + 10
  const count = last - first + 1
  // Un très long planning reste affichable : l'échelle se resserre.
  const px = Math.min(ZOOMS[zoom], 40_000 / count)
  const x = (day: number) => (day - first) * px
  const width = count * px
  const height = lines.length * ROW

  // Le début visible est aujourd'hui (travaux en cours) plutôt que le premier jour du planning.
  const target = running && !fromStart ? Math.max(0, (today - first - 7) * px) : 0
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = target
  }, [target])

  const days = Array.from({ length: count }, (_, i) => first + i)
  const months = days.filter((d, i) => i === 0 || firstOfMonth(d) === d)
  const holidays = (project.holidays ?? [])
    .map(dayOf)
    .filter((d) => d >= first && d <= last && weekday(d) < 5)
  const ticks = px >= 24 ? days : px >= 8 ? days.filter((d) => weekday(d) === 0) : []

  const movable = (row: Row) =>
    !initial &&
    project.can_manage &&
    !row.task.archive_reason &&
    !row.task.validated_at &&
    !row.task.has_children &&
    row.task.progress === 0 &&
    !row.task.actual_start_date &&
    row.task.status !== 'bloquee' &&
    row.start !== null

  const onPointerDown = (event: PointerEvent<HTMLElement>, row: Row, mode: Drag['mode']) => {
    dragged.current = false
    if (event.pointerType === 'touch' || event.button !== 0 || drag || !movable(row)) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ id: row.task.id, mode, x: event.clientX, days: 0 })
  }
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const shift = Math.round((event.clientX - drag.x) / px)
    if (shift !== 0) dragged.current = true
    if (shift !== drag.days) setDrag({ ...drag, days: shift })
  }
  const onPointerUp = (event: PointerEvent<HTMLElement>, row: Row) => {
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    event.currentTarget.releasePointerCapture(event.pointerId)
    if (drag.days === 0 || row.start === null || row.end === null) return setDrag(null)
    // La barre reste où elle a été posée jusqu'à la réponse du serveur.
    const done = () => setDrag(null)
    if (drag.mode === 'move') schedule(row.task, row.start + drag.days, undefined, done)
    else schedule(row.task, row.start, Math.max(row.start, row.end + drag.days), done)
  }
  const onKeyDown = (event: KeyboardEvent, row: Row) => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || !movable(row)) return
    if (row.start === null || row.end === null) return
    event.preventDefault()
    const step = event.key === 'ArrowRight' ? 1 : -1
    if (!event.shiftKey) schedule(row.task, stepDay(row.start, step))
    else if (step === 1 || row.end > row.start)
      schedule(row.task, row.start, Math.max(row.start, stepDay(row.end, step)))
  }

  const position = new Map(lines.flatMap((l) => ('row' in l ? [[l.row.task.id, l] as const] : [])))
  const links = lines.flatMap((line) => {
    if (!('row' in line) || line.row.start === null) return []
    const { row, y } = line
    return row.task.depends_on.flatMap((id) => {
      const from = position.get(id)
      if (!from || !('row' in from) || from.row.end === null) return []
      const x1 = x(from.row.end + 1)
      const x2 = x(row.start ?? 0)
      const y1 = from.y * ROW + ROW / 2
      const y2 = y * ROW + ROW / 2
      const bend = Math.max(x1 + 6, x2 - 8)
      const path =
        x2 - 8 >= x1 + 6
          ? `M${x1},${y1} H${bend} V${y2} H${x2 - 2}`
          : `M${x1},${y1} h6 V${y2 - Math.sign(y2 - y1) * (ROW / 2)} H${x2 - 8} V${y2} H${x2 - 2}`
      return [
        {
          key: `${id}-${row.task.id}`,
          from: id,
          to: row.task.id,
          path,
          critical: row.isCritical && from.row.isCritical,
        },
      ]
    })
  })

  // Tâche survolée ou atteinte au clavier : elle et ses liens directs restent nets, le reste s'efface.
  const near = new Set(watched ? [watched] : [])
  if (watched)
    for (const { from, to } of links) {
      if (from === watched) near.add(to)
      if (to === watched) near.add(from)
    }
  const staged = near.size > 1
  const dim = (on: boolean) => cn('transition-opacity duration-150', on && 'opacity-25')

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Échelle"
          value={zoom}
          onChange={setZoom}
          options={[
            { value: 'jour', label: 'Jour' },
            { value: 'semaine', label: 'Semaine' },
            { value: 'mois', label: 'Mois' },
          ]}
        />
        <ul className="text-footnote text-label-2 flex flex-wrap gap-x-4 gap-y-1">
          {initial && (
            <li className="flex items-center gap-1.5">
              <span className="bg-label-2 h-1 w-5 rounded-full" />
              Initial
            </li>
          )}
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-accent h-2.5 w-5 rounded-full" />{' '}
            {initial ? 'Proposé' : 'Tâche'}
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-label h-2.5 w-5 rounded-full" /> Critique
          </li>
          {rows.some((r) => r.task.is_late) && (
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="bg-danger h-2.5 w-5 rounded-full" /> Échéance dépassée
            </li>
          )}
          {references.length > 0 && (
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="bg-label-2 h-1 w-5 rounded-full" /> Référence
            </li>
          )}
          {px >= 8 && holidays.length > 0 && (
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="bg-label-3/40 h-3 w-3" /> Jour férié
            </li>
          )}
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-label size-2.5 rotate-45" /> Jalon
          </li>
        </ul>
      </div>
      {project.can_manage ? (
        <p id="gantt-aide" className="text-footnote text-label-2">
          Glissez une barre pour la déplacer, son bord droit pour l’allonger. Au clavier : flèches, et Maj +
          flèches pour la durée.
        </p>
      ) : null}
      <div
        ref={scroller}
        className="rounded-card border-separator bg-surface max-h-[75dvh] overflow-auto border [--gantt-left:8.5rem] sm:[--gantt-left:16rem]"
      >
        <div className="relative" style={{ width: `calc(var(--gantt-left) + ${width}px)` }}>
          <div
            className="border-separator bg-surface-2 sticky top-0 z-20 flex border-b"
            style={{ height: HEADER }}
          >
            <div className="bg-surface-2 border-separator text-footnote text-label sticky left-0 z-10 flex w-[var(--gantt-left)] shrink-0 items-end border-r px-3 pb-2 font-medium">
              Tâche
            </div>
            <div aria-hidden="true" className="relative flex-1">
              {months.map((d, i) => {
                const end = months[i + 1] ?? last + 1
                return (
                  <div
                    key={d}
                    className="border-separator text-caption absolute top-0 h-6 overflow-hidden border-l px-1.5 pt-1 font-semibold whitespace-nowrap tabular-nums"
                    style={{ left: x(d), width: (end - d) * px }}
                  >
                    {monthLabel(d)}
                  </div>
                )
              })}
              {ticks.map((d) => (
                <div
                  key={d}
                  className={cn(
                    'text-caption text-label-2 absolute top-6 overflow-hidden px-1 pt-1 whitespace-nowrap tabular-nums',
                    d === today && 'text-label font-bold',
                  )}
                  style={{ left: x(d), width: px >= 24 ? px : px * 7 }}
                >
                  {new Date(d * 86_400_000).getUTCDate()}
                </div>
              ))}
              {today >= first && today <= last && (
                <span
                  className="current-dot absolute bottom-0 -translate-x-1/2 translate-y-1/2"
                  style={{ left: x(today) + px / 2 }}
                />
              )}
            </div>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute overflow-hidden"
            style={{ left: 'var(--gantt-left)', top: HEADER, width, height }}
          >
            {px >= 8
              ? days
                  .filter((d) => weekday(d) === 5)
                  .map((d) => (
                    <div
                      key={d}
                      className="bg-fill/50 absolute inset-y-0"
                      style={{ left: x(d), width: px * 2 }}
                    />
                  ))
              : months.map((d) => (
                  <div
                    key={d}
                    className="border-separator absolute inset-y-0 border-l"
                    style={{ left: x(d) }}
                  />
                ))}
            {px >= 8 &&
              holidays.map((d) => (
                <div
                  key={d}
                  data-gantt="ferie"
                  className="bg-label-3/40 absolute inset-y-0"
                  style={{ left: x(d), width: px }}
                />
              ))}
            {today >= first && today <= last ? (
              <div
                data-gantt="jour"
                className="bg-label/45 absolute inset-y-0 w-px -translate-x-1/2"
                style={{ left: x(today) + px / 2 }}
              />
            ) : null}
            <svg width={width} height={height} className="absolute inset-0" fill="none">
              <defs>
                <marker
                  id="gantt-fleche"
                  viewBox="0 0 6 6"
                  refX="5"
                  refY="3"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="context-stroke" />
                </marker>
              </defs>
              {links.map((l) => (
                <path
                  key={l.key}
                  data-gantt="lien"
                  d={l.path}
                  strokeWidth="1.25"
                  markerEnd="url(#gantt-fleche)"
                  className={cn(
                    l.critical ? 'stroke-label' : 'stroke-label-3',
                    dim(staged && l.from !== watched && l.to !== watched),
                  )}
                />
              ))}
            </svg>
          </div>
          <ul aria-label="Diagramme de Gantt">
            {lines.map((line) => {
              if ('stage' in line) {
                const s = line.rows.flatMap((r) => r.start ?? [])
                const e = line.rows.flatMap((r) => r.end ?? [])
                return (
                  <li key={line.key} data-gantt="ligne" className="flex" style={lineStyle(line.y)}>
                    <div className="bg-surface border-separator text-body sticky left-0 z-10 flex w-[var(--gantt-left)] shrink-0 items-center border-r px-3 font-semibold">
                      <span className="line-clamp-2 leading-tight">
                        {line.stage.position}. {line.stage.name}
                      </span>
                    </div>
                    <div className="relative flex-1">
                      {s.length ? (
                        <div
                          aria-hidden="true"
                          className="bg-label-3 absolute h-1.5 rounded-full"
                          style={{
                            top: ROW / 2 - 3,
                            left: x(Math.min(...s)),
                            width: (Math.max(...e) - Math.min(...s) + 1) * px,
                          }}
                        />
                      ) : null}
                    </div>
                  </li>
                )
              }
              const { row } = line
              const { task } = row
              const old = baseline.get(task.id) ?? reference(row)
              const active = drag?.id === task.id ? drag : null
              const move = active?.mode === 'move' ? active.days : 0
              const grow = active?.mode === 'resize' ? active.days : 0
              const can = movable(row)
              const length =
                row.start === null || row.end === null ? 0 : Math.max(1, row.end - row.start + 1 + grow)
              const label =
                row.start === null || row.end === null
                  ? `${task.name}, à planifier`
                  : `${task.name}, ${row.milestone ? `jalon le ${shortDay(row.start)}` : `du ${shortDay(row.start)} au ${shortDay(row.end)}`}, ${Math.round(task.progress)} %${row.isCritical ? ', critique' : ''}${task.is_late ? ', échéance dépassée' : ''}`
              const tone = task.is_late
                ? {
                    // En retard et critique : rouge, avec le contour du chemin critique.
                    soft: cn('bg-danger-soft', row.isCritical ? 'border-label border-2' : 'border-danger'),
                    full: 'bg-danger',
                  }
                : row.isCritical
                  ? { soft: 'bg-label/10 border-label', full: 'bg-label' }
                  : { soft: 'bg-accent-soft border-accent', full: 'bg-accent' }
              return (
                <li key={line.key} data-gantt="ligne" className="flex" style={lineStyle(line.y)}>
                  <div
                    className="bg-surface border-separator text-footnote sticky left-0 z-10 flex w-[var(--gantt-left)] shrink-0 items-center border-r pr-2"
                    style={{ paddingLeft: `${1.25 + row.depth * 0.75}rem` }}
                  >
                    <span
                      className={cn(
                        'line-clamp-2 leading-tight',
                        task.is_late && 'text-danger font-semibold',
                      )}
                    >
                      {task.name}
                    </span>
                  </div>
                  <div className="relative flex-1">
                    {old && old.start !== null && old.end !== null && (
                      <span
                        data-gantt={initial ? 'initial' : 'reference'}
                        className="bg-label-2 absolute bottom-0.5 h-1 rounded-full"
                        style={{ left: x(old.start), width: Math.max(6, (old.end - old.start + 1) * px) }}
                      />
                    )}
                    {row.start === null ? (
                      <button
                        type="button"
                        onClick={() => onOpen(task)}
                        aria-label={label}
                        className="text-footnote text-label-2 sticky left-[calc(var(--gantt-left)+0.5rem)] h-full px-2 hover:underline"
                      >
                        À planifier
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-gantt="barre"
                        aria-label={label}
                        aria-describedby={can ? 'gantt-aide' : undefined}
                        title={label}
                        onClick={() => {
                          if (!dragged.current) onOpen(task)
                          dragged.current = false
                        }}
                        onPointerEnter={(e) => {
                          if (e.pointerType === 'mouse' && !drag) setWatched(task.id)
                        }}
                        onPointerLeave={() => setWatched(null)}
                        onFocus={(e) => {
                          if (e.currentTarget.matches(':focus-visible')) setWatched(task.id)
                        }}
                        onBlur={() => setWatched(null)}
                        onKeyDown={(e) => onKeyDown(e, row)}
                        onPointerDown={(e) => onPointerDown(e, row, 'move')}
                        onPointerMove={onPointerMove}
                        onPointerUp={(e) => onPointerUp(e, row)}
                        onPointerCancel={() => setDrag(null)}
                        className={cn(
                          'absolute select-none',
                          dim(staged && !near.has(task.id)),
                          can ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                          row.milestone
                            ? 'size-4 rotate-45 rounded-[2px]'
                            : task.has_children
                              ? 'bg-label-3 h-2.5 rounded-full'
                              : cn('h-6 overflow-hidden rounded-md border', tone.soft),
                          row.milestone &&
                            (task.id === selectedId
                              ? 'bg-helmet ring-label ring-2'
                              : task.is_late
                                ? 'bg-danger'
                                : 'bg-label'),
                        )}
                        style={
                          row.milestone
                            ? { left: x(row.start + move) + px / 2 - 8, top: ROW / 2 - 8 }
                            : {
                                left: x(row.start + move),
                                width: Math.max(6, length * px),
                                top: task.has_children ? ROW / 2 - 5 : ROW / 2 - 12,
                              }
                        }
                      >
                        {!row.milestone && !task.has_children ? (
                          <>
                            <span
                              aria-hidden="true"
                              className={cn('absolute inset-y-0 left-0', tone.full)}
                              style={{ width: `${task.progress}%` }}
                            />
                            {can ? (
                              <span
                                aria-hidden="true"
                                data-resize
                                onPointerDown={(e) => onPointerDown(e, row, 'resize')}
                                onPointerMove={onPointerMove}
                                onPointerUp={(e) => onPointerUp(e, row)}
                                className="absolute inset-y-0 right-0 w-2 max-w-1/3 cursor-ew-resize"
                              />
                            ) : null}
                          </>
                        ) : null}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}
