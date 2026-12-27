import { Badge } from '@/components/ui/Badge'
import { SettingsSection } from '@/components/ui/Settings'
import { formatDate } from '@/lib/format'

import { formatPercent, TASK_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import { actualProgress, endGap, expectedProgress, isoOf, type Row, type ViewProps } from './model'

const LIMIT = 8
const iso = (day: number | null) => formatDate(day === null ? null : isoOf(day))

function TaskList({ rows, empty, onOpen }: { rows: Row[]; empty: string } & Pick<ViewProps, 'onOpen'>) {
  if (!rows.length) return <p className="text-body text-label-2 p-4 sm:px-5">{empty}</p>
  return (
    <>
      <ul className="divide-separator divide-y">
        {rows.slice(0, LIMIT).map((row) => (
          <li key={row.task.id}>
            <button
              type="button"
              onClick={() => onOpen(row.task)}
              className="hover:bg-fill/60 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 text-left sm:px-5"
            >
              <span className="min-w-0">
                <span className="text-body block font-semibold">{row.task.name}</span>
                <span className="text-footnote text-label-2 block">
                  {row.start === row.end ? iso(row.start) : `${iso(row.start)} → ${iso(row.end)}`}
                </span>
              </span>
              <span className="flex gap-2">
                {row.isCritical ? <Badge tone="warning">Critique</Badge> : null}
                <StatusBadge map={TASK_STATUS} status={row.task.status} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > LIMIT ? (
        <p className="text-footnote text-label-2 px-4 py-3 sm:px-5">et {rows.length - LIMIT} autres</p>
      ) : null}
    </>
  )
}

/** Deux repères sur la même échelle : avancement réel (barre) et attendu à ce jour (trait). */
function Comparison({
  label,
  rows,
  today,
  stage = false,
}: {
  label: string
  rows: Row[]
  today: number
  stage?: boolean
}) {
  const real = actualProgress(rows, stage)
  const expected = expectedProgress(rows, today, stage)
  if (real === null || expected === null)
    return (
      <li className="text-body flex justify-between gap-3">
        {label} <span className="text-label-2">À planifier</span>
      </li>
    )
  return (
    <li className="flex flex-col gap-1.5">
      <div className="text-body flex flex-wrap justify-between gap-x-3">
        <span className="font-semibold">{label}</span>
        <span className="text-label-2 tabular-nums">
          {formatPercent(Number(real.toFixed(2)))} réalisé · {formatPercent(Math.round(expected))} attendu
        </span>
      </div>
      <div aria-hidden="true" className="bg-fill relative h-2.5 rounded-full">
        <div className="bg-accent h-full rounded-full" style={{ width: `${real}%` }} />
        <div
          className="bg-label absolute -top-1 h-4.5 w-0.5 rounded-full"
          style={{ left: `calc(${expected}% - 1px)` }}
        />
      </div>
    </li>
  )
}

export function OverviewView({ project, rows, today, onOpen }: ViewProps) {
  const leaves = rows.filter(
    (r) => r.unit && !r.task.archive_reason && (!r.task.work_kind || r.task.work_kind === 'work'),
  )
  const open = leaves.filter((r) => r.task.status !== 'terminee')
  const byStart = (a: Row, b: Row) => (a.start ?? Infinity) - (b.start ?? Infinity)
  const late = open.filter((r) => r.task.is_late).sort((a, b) => (a.end ?? 0) - (b.end ?? 0))
  const blocked = open.filter((r) => r.task.status === 'bloquee')
  const soon = open
    .filter(
      (r) => r.start !== null && r.start <= today + 14 && !r.task.is_late && r.task.status !== 'bloquee',
    )
    .sort(byStart)
  const milestones = rows.filter((r) => r.milestone).sort(byStart)
  const compared = leaves.filter((r) => endGap(r, today) !== null)
  const stages = project.stages
    .map((stage) => ({
      stage,
      rows: rows.filter((r) => r.stage.id === stage.id && !r.task.has_children && !r.task.archive_reason),
    }))
    .filter((s) => s.rows.length)
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <SettingsSection
        padded
        title="Prévu et réalisé"
        description="Le trait indique le temps écoulé au début du jour sur le calendrier actuel. L’onglet Suivi compare le réalisé à la fin de journée du planning de référence."
        className="lg:col-span-2"
      >
        <ul className="flex flex-col gap-4">
          <Comparison label="Ensemble" rows={leaves} today={today} />
          {stages.map(({ stage, rows: own }) => (
            <Comparison
              stage
              key={stage.id}
              label={`${stage.position}. ${stage.name}`}
              rows={own}
              today={today}
            />
          ))}
        </ul>
      </SettingsSection>
      <SettingsSection title={`Échéances dépassées (${late.length})`}>
        <TaskList rows={late} empty="Aucune échéance dépassée." onOpen={onOpen} />
      </SettingsSection>
      <SettingsSection title={`Bloquées (${blocked.length})`}>
        <TaskList rows={blocked} empty="Aucune tâche bloquée." onOpen={onOpen} />
      </SettingsSection>
      <SettingsSection title="En cours et à venir sous 14 jours">
        <TaskList rows={soon} empty="Rien de prévu sous 14 jours." onOpen={onOpen} />
      </SettingsSection>
      <SettingsSection title="Jalons" description="Tâches de durée nulle : points de contrôle du chantier.">
        <TaskList rows={milestones} empty="Aucun jalon." onOpen={onOpen} />
      </SettingsSection>
      {compared.length ? (
        <SettingsSection
          padded
          title="Écarts sur les dates de fin"
          description="En jours calendaires. Fin réelle, ou aujourd’hui si l’échéance est dépassée."
          className="lg:col-span-2"
        >
          <div className="overflow-x-auto">
            <table className="text-body w-full">
              <thead className="text-footnote text-label-2 text-left">
                <tr>
                  <th className="py-2 pr-4 font-medium">Tâche</th>
                  <th className="py-2 pr-4 font-medium">Fin prévue</th>
                  <th className="py-2 pr-4 font-medium">Fin réelle</th>
                  <th className="py-2 text-right font-medium">Écart</th>
                </tr>
              </thead>
              <tbody className="divide-separator divide-y">
                {compared.map((r) => {
                  const gap = endGap(r, today) ?? 0
                  return (
                    <tr key={r.task.id}>
                      <th scope="row" className="py-2 pr-4 text-left font-semibold">
                        {r.task.name}
                      </th>
                      <td className="py-2 pr-4 whitespace-nowrap">{iso(r.end)}</td>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        {r.task.actual_end_date ? formatDate(r.task.actual_end_date) : 'Non terminée'}
                      </td>
                      <td
                        className={`py-2 text-right whitespace-nowrap tabular-nums ${gap > 0 ? 'text-danger font-semibold' : 'text-success'}`}
                      >
                        {gap > 0 ? `+${gap} j` : gap < 0 ? `−${-gap} j` : 'À l’heure'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </SettingsSection>
      ) : null}
    </div>
  )
}
