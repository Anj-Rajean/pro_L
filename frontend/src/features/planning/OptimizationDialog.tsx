import { useQuery } from '@tanstack/react-query'
import { Check, ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { formatDate, formatDateTime, today } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { formatAr } from '../business/labels'
import { useApiMutation } from '../business/queries'
import type { ProjectDetail } from '../business/types'
import { useProjectAction } from '../projects/useProjectAction'
import { optimizationDefaults } from './optimizationDefaults'
import { GanttView } from './GanttView'
import { buildRows, dayOf } from './model'

const objectives = {
  duration: 'Finir le plus tôt possible',
  resources: 'Mobiliser le moins d’ouvriers',
  cost: 'Dépenser le moins possible',
}
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
export interface Options {
  objective: keyof typeof objectives
  capacity: number | null
  deadline: string | null
  daily_cost: number
  mobilization_cost: number
  locked: string[]
  shortages: { start: string; end: string; unavailable: number }[]
  incidents: { task_id: string; material_id: string | null; available_on: string; reason: string }[]
  delays: Record<string, number>
}
interface Metrics {
  days: number
  cost: number | null
  peak: number
  late_days: number
  finish: string | null
  incomplete: boolean
}
export interface Scenario {
  id: string
  created_at: string
  applied_at: string | null
  parameters: Options
  snapshot: Pick<ProjectDetail, 'tasks' | 'stages'>
  result: {
    allocation?: { start: string; end: string; used: number; available: number; tasks: string[] }[]
    optimal: boolean
    before: Metrics
    after: Metrics
    assumptions: string[]
    changes: {
      id: string
      name: string
      start: string | null
      end: string | null
      proposed_start: string | null
      proposed_end: string | null
      workers?: number
      critical: boolean
      reason: string
    }[]
  }
}

/** Détail secondaire : une ligne discrète, ouverte à la demande. */
function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-separator border-t">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronRight
          className="text-label-3 size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  )
}

interface Fields {
  objective: Options['objective']
  capacity: string
  daily_cost: string
  mobilization_cost: string
  resumes: string[]
}

/** Ne demande que ce que le projet et le suivi ne savent pas déjà. */
function Configuration({
  project,
  busy,
  failed,
  onRun,
  source,
  history,
}: {
  project: ProjectDetail
  source: Scenario | undefined
  history: Scenario[]
  busy: boolean
  failed: boolean
  onRun: (options: Options) => void
}) {
  const [{ blocked, delays, knownCapacity, capacityHint, values }] = useState(() =>
    optimizationDefaults(project, history, source, today()),
  )
  const [editing, setEditing] = useState(!knownCapacity || !!source)
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<Fields>({ defaultValues: values })
  const objective = useWatch({ control, name: 'objective' })
  const askCapacity = editing || failed
  const submit = handleSubmit((fields) => {
    const withCosts = fields.objective === 'cost'
    const daily_cost = withCosts ? Number(fields.daily_cost) : 0
    const mobilization_cost = withCosts ? Number(fields.mobilization_cost) : 0
    if (withCosts && !daily_cost && !mobilization_cost) {
      setError('root', { message: 'Indiquez au moins un des deux frais.' })
      return
    }
    onRun({
      objective: fields.objective,
      capacity: Number(fields.capacity) || null,
      daily_cost,
      mobilization_cost,
      deadline: null,
      locked: [],
      shortages: [],
      delays: {},
      incidents: delays.map((d, i) => ({
        task_id: d.task_id,
        material_id: null,
        reason: d.reason,
        available_on: d.available_on || (fields.resumes[i] ?? ''),
      })),
    })
  })
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <fieldset>
        <legend className="sr-only">Priorité</legend>
        {Object.entries(objectives).map(([value, label]) => (
          <label
            key={value}
            className="border-separator text-label-2 has-checked:text-label has-focus-visible:outline-accent flex min-h-14 cursor-pointer items-center justify-between border-b has-checked:font-semibold has-focus-visible:outline-2"
          >
            <input type="radio" value={value} className="peer sr-only" {...register('objective')} />
            {label}
            <Check className="text-accent invisible size-5 peer-checked:visible" aria-hidden="true" />
          </label>
        ))}
        {!askCapacity && (
          <div className="flex min-h-14 items-center justify-between">
            <span>{plural(Number(values.capacity), 'ouvrier')} sur le chantier</span>
            <Button variant="plain" size="sm" className="-mr-3" onClick={() => setEditing(true)}>
              Modifier l’effectif
            </Button>
          </div>
        )}
      </fieldset>
      <div className="flex flex-col gap-4 empty:hidden">
        {askCapacity && (
          <Input
            label="Ouvriers disponibles"
            hint={capacityHint}
            type="number"
            min={1}
            max={10000}
            required
            {...register('capacity')}
          />
        )}
        {objective === 'cost' && (
          <>
            <Input
              label="Frais de chantier par jour (Ar)"
              type="number"
              min={0}
              max={1e9}
              placeholder="0"
              {...register('daily_cost')}
            />
            <Input
              label="Frais d’installation par ouvrier (Ar)"
              type="number"
              min={0}
              max={1e9}
              placeholder="0"
              {...register('mobilization_cost')}
            />
          </>
        )}
        {delays.map(
          (d, i) =>
            !d.available_on && (
              <Input
                key={d.task_id}
                label={`Reprise de « ${d.name} » possible le`}
                hint={`Retard signalé : ${d.reason}`}
                type="date"
                min={today()}
                required
                {...register(`resumes.${i}`)}
              />
            ),
        )}
      </div>
      {(blocked.length > 0 || delays.some((d) => d.available_on)) && (
        <div className="text-footnote text-label-2 flex flex-col gap-1">
          {delays.map(
            (d) =>
              d.available_on && (
                <p key={d.task_id}>
                  Retard pris en compte : {d.name}, reprise le {formatDate(d.available_on)}.
                </p>
              ),
          )}
          {blocked.length > 0 && (
            <p>Tâches bloquées, dates inchangées : {blocked.map((t) => t.name).join(', ')}.</p>
          )}
        </div>
      )}
      {errors.root?.message && <Alert>{errors.root.message}</Alert>}
      <Button className="self-end" type="submit" loading={busy}>
        Proposer un planning
      </Button>
    </form>
  )
}

function Comparison({ project, scenario }: { project: ProjectDetail; scenario: Scenario }) {
  const { before, after, changes, optimal, assumptions } = scenario.result
  const parameters = scenario.parameters
  const byId = new Map(changes.map((c) => [c.id, c]))
  const original = {
    ...project,
    ...scenario.snapshot,
    can_manage: false,
    tasks: scenario.snapshot.tasks.filter((t) => byId.has(t.id)),
  }
  const proposed = {
    ...original,
    tasks: original.tasks.map((t) => {
      const change = byId.get(t.id)
      return change
        ? { ...t, start_date: change.proposed_start, end_date: change.proposed_end, is_late: false }
        : t
    }),
  }
  const stageDates = original.stages.flatMap((stage) => {
    const range = (plan: ProjectDetail) => {
      const leaves = plan.tasks.filter((t) => t.stage_id === stage.id && !t.has_children && !t.archive_reason)
      if (!leaves.length || leaves.some((t) => !t.start_date || !t.end_date)) return 'Dates incomplètes'
      const first = leaves.map((t) => t.start_date).sort()[0]
      const last = leaves
        .map((t) => t.end_date)
        .sort()
        .at(-1)
      return `${formatDate(first)} – ${formatDate(last)}`
    }
    const current = range(original),
      next = range(proposed)
    return current === next ? [] : [{ stage, current, next }]
  })
  const rows = buildRows(proposed, []).map((r) => ({ ...r, isCritical: !!byId.get(r.task.id)?.critical }))
  const [focus, setFocus] = useState('')
  const gain =
    before.finish && after.finish && !before.incomplete
      ? Math.round((Date.parse(before.finish) - Date.parse(after.finish)) / 864e5)
      : null
  const verdict =
    gain === null
      ? ''
      : gain === 0
        ? 'Même date que le planning actuel. '
        : `${plural(Math.abs(gain), 'jour')} plus ${gain > 0 ? 'tôt' : 'tard'} que le planning actuel. `
  const metrics = [
    ['Durée', `${before.days} j ouvrés`, `${after.days} j ouvrés`],
    ['Retard', `${before.late_days} j`, `${after.late_days} j`],
    ['Ouvriers au maximum', String(before.peak), String(after.peak)],
    ...(after.cost === null ? [] : [['Coût prévu', formatAr(before.cost), formatAr(after.cost)]]),
  ]
  const groups = new Set(original.tasks.filter((t) => t.has_children).map((t) => t.id))
  const moved = changes.filter(
    (c) => !groups.has(c.id) && (c.start !== c.proposed_start || c.end !== c.proposed_end),
  )
  return (
    <div className="flex flex-col gap-8">
      <div className="pt-4 text-center">
        <p className="text-label-2">Fin des travaux</p>
        <p className="text-title1 sm:text-large mt-1 font-semibold tracking-tight">
          {formatDate(after.finish)}
        </p>
        <p className="text-label-2 mx-auto mt-3 max-w-md text-balance">
          {verdict}
          {optimal ? 'On ne peut pas faire mieux avec ces réglages.' : 'Il existe peut-être mieux.'}
        </p>
        {scenario.applied_at && (
          <p className="text-footnote text-label-2 mt-2">Appliqué le {formatDateTime(scenario.applied_at)}</p>
        )}
      </div>
      {(before.incomplete || after.incomplete) && (
        <Alert tone="warning">Il manque des dates : ces chiffres sont incomplets.</Alert>
      )}
      {assumptions.length > 0 && <Alert tone="warning">{assumptions.join(' ')}</Alert>}
      <dl className="flex flex-wrap justify-center gap-x-12 gap-y-6 text-center">
        {metrics.map(([label, a, b]) => (
          <div key={label}>
            <dt className="text-label-2 text-footnote">{label}</dt>
            <dd className="text-headline mt-1 font-semibold tabular-nums">{b}</dd>
            {a !== b && <dd className="text-label-2 text-footnote tabular-nums">avant : {a}</dd>}
          </div>
        ))}
      </dl>
      <section>
        <h3 className="font-semibold">
          {moved.length ? `${plural(moved.length, 'tâche')} à déplacer` : 'Aucune tâche à déplacer'}
        </h3>
        <ul className="divide-separator divide-y">
          {moved.map((c) => (
            <li key={c.id} className="flex flex-col justify-between gap-x-8 gap-y-1 py-4 sm:flex-row">
              <div>
                <p>{c.name}</p>
                <p className="text-footnote text-label-2">{c.reason}</p>
              </div>
              <div className="shrink-0 tabular-nums sm:text-right">
                <p>
                  {formatDate(c.proposed_start)} – {formatDate(c.proposed_end)}
                </p>
                <p className="text-footnote text-label-2">
                  {c.start && c.end
                    ? `avant : ${formatDate(c.start)} – ${formatDate(c.end)}`
                    : 'avant : dates incomplètes'}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <div>
        <Disclosure title="Gantt avant et après">
          <div className="mt-3 flex flex-col gap-3">
            <GanttView
              project={proposed}
              initial={buildRows(original, [])}
              rows={rows}
              today={dayOf(today())}
              fromStart
              onAction={() => undefined}
              selectedId={focus}
              onOpen={(t) => setFocus(t.id)}
            />
            {focus && (
              <Alert tone="info">
                {byId.get(focus)?.name} · {byId.get(focus)?.reason}
              </Alert>
            )}
            {stageDates.length > 0 && (
              <section>
                <h3 className="font-semibold">Dates des étapes modifiées</h3>
                <ul>
                  {stageDates.map(({ stage, current, next }) => (
                    <li key={stage.id} className="py-1">
                      <strong>{stage.name}</strong> · {current} → {next}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </Disclosure>
        {!!scenario.result.allocation?.length && (
          <Disclosure title="Ouvriers par période">
            <div className="max-h-64 overflow-auto">
              {scenario.result.allocation.map((row) => (
                <div key={row.start} className="grid gap-1 py-2 sm:grid-cols-2">
                  <span>
                    {formatDate(row.start)} – {formatDate(row.end)} · {row.used}/{row.available} ouvriers
                  </span>
                  <progress className="accent-accent w-full" value={row.used} max={row.available} />
                  <p className="text-label-2 text-footnote sm:col-span-2">
                    {row.tasks.map((id) => `${byId.get(id)?.name} (${byId.get(id)?.workers})`).join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </Disclosure>
        )}
        <Disclosure title="Réglages utilisés">
          <p className="text-label-2 text-footnote">
            {objectives[parameters.objective]} · {parameters.capacity ?? '—'} ouvriers disponibles
            {parameters.deadline && ` · Fin au plus tard le ${formatDate(parameters.deadline)}`}
            {(parameters.daily_cost > 0 || parameters.mobilization_cost > 0) &&
              ` · ${formatAr(parameters.daily_cost)} par jour et ${formatAr(parameters.mobilization_cost)} par ouvrier, en plus des matériaux et de la main-d’œuvre`}
          </p>
          <ul className="text-footnote text-label-2">
            {parameters.shortages.map((a, i) => (
              <li key={i}>
                {plural(a.unavailable, 'ouvrier')} en moins du {formatDate(a.start)} au {formatDate(a.end)}
              </li>
            ))}
            {parameters.incidents.map((a, i) => (
              <li key={`retard-${i}`}>
                {byId.get(a.task_id)?.name} ne peut pas reprendre avant le {formatDate(a.available_on)} ·{' '}
                {a.reason}
              </li>
            ))}
            {parameters.locked.map((id) => (
              <li key={id}>Dates gardées pour {byId.get(id)?.name}</li>
            ))}
            {Object.entries(parameters.delays).map(([id, n]) => (
              <li key={id}>
                {n} j d’attente après {byId.get(id)?.name}
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </div>
  )
}

export function OptimizationDialog({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const path = `/projects/${project.id}/planning/scenarios`
  const key = ['planning-scenarios', project.id]
  const history = useQuery({ queryKey: key, queryFn: () => api<Scenario[]>(path) })
  const run = useApiMutation<Scenario, Options>((body) => ({ path, method: 'POST', body }), {
    invalidate: [key],
  })
  const apply = useProjectAction<string>(project.id, (id) => ({
    path: `${path}/${id}/apply`,
    method: 'POST',
  }))
  async function propose(body: Options) {
    try {
      setSelected((await run.mutateAsync(body)).id)
    } catch {
      // L’erreur est affichée sous le formulaire.
    }
  }
  const [source, setSource] = useState<Scenario>()
  const [selected, setSelected] = useState('')
  const [confirm, setConfirm] = useState(false)
  const { notify } = useToast()
  const scenario =
    history.data?.find((s) => s.id === selected) ?? (run.data?.id === selected ? run.data : undefined)
  const canApply = project.can_manage && scenario && !scenario.applied_at
  const title = project.can_manage ? 'Optimiser le planning' : 'Historique des scénarios'
  return (
    <>
      <Dialog
        open
        title={title}
        description={scenario ? undefined : 'Rien ne change avant votre accord.'}
        size={scenario ? 'xl' : 'md'}
        className={scenario ? 'max-w-4xl!' : undefined}
        onClose={onClose}
        footer={
          project.can_manage && scenario ? (
            <>
              <Button
                variant="plain"
                onClick={() => {
                  setSource(scenario)
                  setSelected('')
                  apply.reset()
                  run.reset()
                }}
              >
                Modifier les réglages
              </Button>
              {canApply && <Button onClick={() => setConfirm(true)}>Appliquer ces dates</Button>}
            </>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-5">
          {history.isError && <ErrorState error={history.error} onRetry={() => void history.refetch()} />}
          {project.can_manage && !history.isPending && (
            <div hidden={!!scenario}>
              <Configuration
                key={source?.id ?? 'new'}
                source={source}
                history={history.data ?? []}
                project={project}
                busy={run.isPending}
                failed={run.isError}
                onRun={(body) => void propose(body)}
              />
            </div>
          )}

          {run.isError && <Alert>{errorMessage(run.error)}</Alert>}
          {(project.can_manage ? !scenario && !!history.data?.length : true) && (
            <Select
              label="Propositions enregistrées"
              disabled={run.isPending}
              value={selected}
              onChange={(e) => {
                setSelected(e.target.value)
                setSource(undefined)
                run.reset()
                apply.reset()
              }}
              placeholder={project.can_manage ? 'Nouvelle proposition' : 'Choisir une proposition'}
              options={(history.data ?? []).map((s, i, list) => ({
                value: s.id,
                label: `N° ${list.length - i} · ${formatDateTime(s.created_at)} · ${objectives[s.parameters.objective]} · ${s.applied_at ? 'Appliquée' : 'Non appliquée'}`,
              }))}
            />
          )}
          {scenario && <Comparison key={scenario.id} project={project} scenario={scenario} />}
          {apply.isError && <Alert>{errorMessage(apply.error)}</Alert>}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirm}
        title="Appliquer les dates proposées ?"
        description="Les dates, la fin des travaux et le nombre d’ouvriers vont changer. Les anciennes dates restent dans l’historique."
        confirmLabel="Appliquer les dates"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          try {
            await apply.mutateAsync(selected)
            await history.refetch()
            notify('Nouvelles dates appliquées.')
            onClose()
          } catch {
            setConfirm(false)
          }
        }}
      />
    </>
  )
}
