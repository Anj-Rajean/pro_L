import { Alert } from '@/components/ui/States'
import { cn } from '@/lib/cn'

import { formatNumber } from '../business/labels'
import { leafEdges, pertLayout, type ViewProps } from './model'

const W = 208
const H = 112
const GAP_X = 64
const GAP_Y = 24

/** Réseau des tâches : dates au plus tôt, au plus tard et marges calculées par le serveur (CPM). */
export function PertView({ project, rows, onOpen }: ViewProps) {
  const nodes = rows.flatMap((r) => (r.critical ? [{ ...r, critical: r.critical }] : []))
  if (!nodes.length)
    return (
      <Alert tone="info" title="Réseau indisponible">
        Renseignez la durée en jours ouvrés de toutes les tâches, ou élargissez les filtres.
      </Alert>
    )
  const ids = nodes.map((n) => n.task.id)
  const edges = leafEdges(project.tasks)
  const layout = pertLayout(ids, edges)
  const at = (id: string) => {
    const p = layout.get(id)
    return p ? { x: p.col * (W + GAP_X), y: p.row * (H + GAP_Y) } : null
  }
  const critical = new Set(nodes.filter((n) => n.critical.critical).map((n) => n.task.id))
  const places = [...layout.values()]
  const width = (Math.max(...places.map((p) => p.col)) + 1) * (W + GAP_X) - GAP_X
  const height = (Math.max(...places.map((p) => p.row)) + 1) * (H + GAP_Y) - GAP_Y
  const names = new Map(project.tasks.map((t) => [t.id, t.name]))
  const n = formatNumber
  return (
    <div className="flex flex-col gap-3">
      <p className="text-footnote text-label-2">
        En jours ouvrés depuis le début du projet. En rouge : chemin critique, sans marge.
      </p>
      <div className="rounded-card border-separator bg-surface shadow-card max-h-[75dvh] overflow-auto border p-5">
        <div className="relative" style={{ width, height }}>
          <svg aria-hidden="true" width={width} height={height} fill="none" className="absolute inset-0">
            <defs>
              <marker
                id="pert-fleche"
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="8"
                markerHeight="8"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8 Z" fill="context-stroke" />
              </marker>
            </defs>
            {edges.map(({ from, to }) => {
              const a = at(from)
              const b = at(to)
              if (!a || !b) return null
              const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x - 2, b.y + H / 2]
              const bend = Math.max(GAP_X / 2, (x2 - x1) / 2)
              const hot = critical.has(from) && critical.has(to)
              return (
                <path
                  key={`${from}-${to}`}
                  d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`}
                  strokeWidth={hot ? 2 : 1.25}
                  markerEnd="url(#pert-fleche)"
                  className={hot ? 'stroke-danger' : 'stroke-label-3'}
                />
              )
            })}
          </svg>
          <ol aria-label="Réseau PERT">
            {nodes.map(({ task, critical: c }) => {
              const p = at(task.id)
              const after = edges.filter((e) => e.to === task.id).map((e) => names.get(e.from) ?? '')
              return (
                <li key={task.id} className="absolute" style={{ left: p?.x, top: p?.y, width: W, height: H }}>
                  <button
                    type="button"
                    onClick={() => onOpen(task)}
                    aria-label={`${task.name}, durée ${n(c.duration_days)} j, au plus tôt ${n(c.early_start)} à ${n(c.early_finish)}, au plus tard ${n(c.late_start)} à ${n(c.late_finish)}, ${c.critical ? 'critique' : `marge ${n(c.total_float)} j`}${after.length ? `, après ${after.join(', ')}` : ''}`}
                    className={cn(
                      'bg-surface rounded-control hover:bg-surface-2 flex size-full flex-col border text-center tabular-nums',
                      c.critical ? 'border-warning border-2' : 'border-control',
                    )}
                  >
                    <span className="text-caption border-separator grid w-full grid-cols-3 border-b py-1">
                      <span title="Début au plus tôt">{n(c.early_start)}</span>
                      <span className="font-semibold" title="Durée">
                        {n(c.duration_days)} j
                      </span>
                      <span title="Fin au plus tôt">{n(c.early_finish)}</span>
                    </span>
                    <span className="text-footnote flex flex-1 items-center justify-center px-2 leading-tight font-semibold">
                      <span className="line-clamp-2">{task.name}</span>
                    </span>
                    <span className="text-caption border-separator grid w-full grid-cols-3 border-t py-1">
                      <span title="Début au plus tard">{n(c.late_start)}</span>
                      <span title="Marge totale" className={c.critical ? 'text-warning font-semibold' : ''}>
                        M {n(c.total_float)}
                      </span>
                      <span title="Fin au plus tard">{n(c.late_finish)}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      </div>
      <p className="text-footnote text-label-2">
        Dans chaque case : en haut, début au plus tôt, durée et fin au plus tôt ; en bas, début au plus tard,
        marge totale (M) et fin au plus tard.
      </p>
    </div>
  )
}
