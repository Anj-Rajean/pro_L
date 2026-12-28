import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { Checkbox } from '@/components/ui/Checkbox'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Figures, type Figure } from '@/components/ui/Figures'
import { SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { api, apiBlob } from '@/lib/api'
import { saveBlob } from '@/lib/download'
import { formatDate, today } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { formatNumber } from '../business/labels'
import { taskActions } from '../planning/taskActions'
import { BlockDialog, ProgressDialog } from './TaskDialogs'
import { useProjectContext } from './useProjectContext'

interface Point {
  day: string
  planned: number | null
  actual: number | null
  gap: number | null
}
interface Work extends Point {
  id: string
  name: string
  late: boolean
  delay: string | null
  blocked: string | null
  end: string | null
}
interface Report {
  summary: Point
  curve: Point[]
  tasks: Work[]
}

const percent = (n: number | null) => (n === null ? '—' : formatNumber(n) + ' %')
const gap = (n: number | null) => (n === null ? '—' : (n > 0 ? '+' : '') + formatNumber(n) + ' pts')

function Curve({ points }: { points: Point[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const last = points.length - 1
  const index = Math.min(hover ?? last, last)
  const selected = points[index]
  const first = points[0]
  const end = points[last]
  if (!selected || !first || !end || end.actual === null)
    return <p>Donnez une durée aux tâches pour voir la courbe.</p>
  const x = (i: number) => (last ? (100 * i) / last : 100)
  return (
    <div className="space-y-3">
      <div className="text-body flex flex-wrap justify-between gap-2">
        <strong>{formatDate(selected.day)}</strong>
        <span className="text-label-2">┄ Prévu {percent(selected.planned)}</span>
        <span className="text-accent font-semibold">━ Réalisé {percent(selected.actual)}</span>
        <span>Écart {gap(selected.gap)}</span>
      </div>
      <div className="text-footnote text-label-2 grid grid-cols-[auto_1fr] gap-3">
        <div className="flex flex-col justify-between tabular-nums">
          {[100, 75, 50, 25, 0].map((n) => (
            <span key={n}>{n} %</span>
          ))}
        </div>
        <div className="relative my-2 h-48">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-label="Évolution de l’avancement prévu et réalisé"
            role="img"
            className="h-full w-full overflow-visible"
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              setHover(Math.max(0, Math.round((last * (e.clientX - box.left)) / box.width)))
            }}
          >
            {[0, 25, 50, 75, 100].map((y) => (
              <line
                key={y}
                x2="100"
                y1={y}
                y2={y}
                stroke="currentColor"
                opacity=".2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {(['planned', 'actual'] as const).map(
              (key) =>
                end[key] !== null && (
                  <polyline
                    key={key}
                    points={points.map((p, i) => String(x(i)) + ',' + String(100 - (p[key] ?? 0))).join(' ')}
                    fill="none"
                    stroke="currentColor"
                    className={key === 'actual' ? 'text-accent' : 'text-label-2'}
                    strokeWidth="3"
                    strokeDasharray={key === 'planned' ? '6 5' : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                ),
            )}
            <line
              x1={x(index)}
              x2={x(index)}
              y2="100"
              stroke="currentColor"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {selected.actual !== null && (
            <span
              className="bg-helmet border-label pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
              style={{ left: String(x(index)) + '%', top: String(100 - selected.actual) + '%' }}
            />
          )}
        </div>
      </div>
      {last > 0 && (
        <>
          <input
            className="block w-full"
            aria-label="Parcourir les dates de la courbe"
            aria-valuetext={formatDate(selected.day)}
            type="range"
            min={0}
            max={last}
            value={index}
            onChange={(e) => setHover(Number(e.target.value))}
          />
          <div className="text-footnote text-label-2 flex justify-between">
            <span>{formatDate(first.day)}</span>
            <span>{formatDate(end.day)}</span>
          </div>
        </>
      )}
    </div>
  )
}

export function ProgressPage() {
  const project = useProjectContext()
  const [day, setDay] = useState(today)
  const [dialog, setDialog] = useState<{ id: string; block: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [issues, setIssues] = useState(false)
  const path = '/projects/' + project.id + '/progress-report'
  const query = useQuery({
    queryKey: ['projects', 'progress', project.id, day],
    queryFn: () => api<Report>(path + '?day=' + day),
  })
  const download = async () => {
    setBusy(true)
    setError('')
    try {
      saveBlob(
        await apiBlob(path + '/pdf?day=' + day),
        'Avancement-' + project.reference + '-' + day + '.pdf',
      )
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const data = query.data
  const task = project.tasks.find((t) => t.id === dialog?.id)
  const journal = '/projets/' + project.id + '/historique'
  const concerns = data?.tasks.filter((t) => t.blocked || t.delay || t.late) ?? []
  const tasks = issues ? concerns : (data?.tasks ?? [])
  // Seules les valeurs connues s'affichent.
  const figures: Figure[] = []
  if (data) {
    const { planned, actual, gap: difference } = data.summary
    if (actual !== null) figures.push({ label: 'Réalisé', value: percent(actual) })
    if (planned !== null) figures.push({ label: 'Prévu', value: percent(planned) })
    if (difference !== null) figures.push({ label: 'Écart', value: gap(difference), danger: difference < 0 })
    if (concerns.length)
      figures.push({
        label: 'Retards et blocages',
        value: String(concerns.length),
        to: journal + '?type=incident',
        danger: true,
      })
  }
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Input
          label="Situation au"
          type="date"
          max={today()}
          value={day}
          onChange={(e) => {
            if (e.target.validity.valid && e.target.value) setDay(e.target.value)
          }}
        />
        <Button variant="secondary" onClick={() => void download()} loading={busy} disabled={!data}>
          Télécharger le rapport PDF
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
      {query.isPending ? (
        <PageSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        data && (
          <>
            {figures.length ? <Figures label="Situation des travaux" items={figures} /> : null}
            <SettingsSection
              flat
              padded
              title="Évolution des travaux"
              description="Une tâche longue compte plus qu’une courte. Le prévu s’affiche quand toutes les tâches ont une date de référence."
            >
              <Curve key={day} points={data.curve} />
            </SettingsSection>
            <SettingsSection flat padded title="Détail des tâches">
              <div className="mb-4 flex flex-wrap justify-between gap-3">
                <Checkbox
                  label="Retards et blocages uniquement"
                  checked={issues}
                  onChange={(e) => setIssues(e.target.checked)}
                />
                <Link className="text-accent" to={journal + '?jour=' + day}>
                  Journal du {formatDate(day)}
                </Link>
              </div>
              {!tasks.length ? (
                <p>{issues ? 'Aucun retard ni blocage à cette date.' : 'Aucun travail à suivre.'}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="text-body w-full text-right tabular-nums">
                    <thead>
                      <tr className="text-label-2">
                        <th className="text-left">Tâche</th>
                        <th className="px-2 max-sm:hidden">Prévu</th>
                        <th className="px-2">Réalisé</th>
                        <th className="px-2">Écart</th>
                        <th>Suivi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-separator divide-y">
                      {tasks.map((row) => {
                        const current = project.tasks.find((t) => t.id === row.id)
                        const actions = current && day === today() ? taskActions(project, current) : null
                        return (
                          <tr key={row.id}>
                            <td className="max-w-sm py-3 text-left break-words sm:min-w-40">
                              <strong>{row.name}</strong>
                              <p className={row.late ? 'text-danger' : 'text-label-2'}>
                                {row.late ? 'Fin de référence dépassée' : 'Fin de référence'} ·{' '}
                                {formatDate(row.end)}
                              </p>
                              {row.delay && <p>Retard · {row.delay}</p>}
                              {row.blocked && <p>Blocage · {row.blocked}</p>}
                            </td>
                            <td className="px-2 whitespace-nowrap max-sm:hidden">{percent(row.planned)}</td>
                            <td className="px-2 whitespace-nowrap">{percent(row.actual)}</td>
                            <td
                              className={
                                row.gap !== null && row.gap < 0
                                  ? 'text-danger px-2 whitespace-nowrap'
                                  : 'px-2 whitespace-nowrap'
                              }
                            >
                              {gap(row.gap)}
                            </td>
                            <td>
                              <div className="flex flex-wrap items-center justify-end gap-2 pl-3">
                                {actions?.progress && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    aria-label={`Mettre à jour l’avancement de ${row.name}`}
                                    onClick={() => setDialog({ id: row.id, block: false })}
                                  >
                                    Mettre à jour
                                  </Button>
                                )}
                                {actions?.block && (
                                  <Button
                                    size="sm"
                                    variant="plain"
                                    onClick={() => setDialog({ id: row.id, block: true })}
                                  >
                                    {row.blocked ? 'Lever le blocage' : 'Signaler un blocage'}
                                  </Button>
                                )}
                                <Link className="text-accent" to={journal + '?tache=' + row.id}>
                                  Journal
                                </Link>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </SettingsSection>
          </>
        )
      )}
      {task &&
        dialog &&
        (dialog.block ? (
          <BlockDialog project={project} task={task} onClose={() => setDialog(null)} />
        ) : (
          <ProgressDialog editable project={project} task={task} onClose={() => setDialog(null)} />
        ))}
    </div>
  )
}
