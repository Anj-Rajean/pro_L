import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'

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
import { GanttView } from './GanttView'
import { buildRows, dayOf } from './model'

const objectives = {
  duration: 'Durée minimale',
  resources: 'Pic d’effectif minimal',
  cost: 'Coût minimal',
}
interface Options {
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
interface Scenario {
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

type Fields = Pick<Options, 'objective' | 'shortages' | 'incidents'> & {
  capacity: string
  deadline: string
  daily_cost: string
  mobilization_cost: string
  tasks: { locked: boolean; delay: string }[]
  alternatives: string
}

function Configuration({
  project,
  busy,
  onRun,
  initial,
  delay,
}: {
  project: ProjectDetail
  delay: boolean
  initial: Options | undefined
  busy: boolean
  onRun: (options: Options, capacities: number[]) => void
}) {
  const tasks = project.tasks.filter((t) => !t.archive_reason)
  const leaves = tasks.filter(
    (t) => !tasks.some((c) => c.parent_id === t.id) && t.progress < 100 && t.status !== 'terminee',
  )
  const incident = { task_id: leaves[0]?.id ?? '', material_id: null, available_on: today(), reason: '' }
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<Fields>({
    defaultValues: initial
      ? {
          objective: initial.objective,
          capacity: String(initial.capacity ?? project.workforce_capacity ?? ''),
          deadline: initial.deadline ?? '',
          daily_cost: String(initial.daily_cost),
          mobilization_cost: String(initial.mobilization_cost),
          incidents: [
            ...initial.incidents.filter((a) => leaves.some((t) => t.id === a.task_id)),
            ...(delay ? [incident] : []),
          ],
          shortages: initial.shortages,
          tasks: tasks.map((t) => ({
            locked: initial.locked.includes(t.id) && !!t.start_date && !!t.end_date,
            delay: String(initial.delays[t.id] ?? ''),
          })),
        }
      : {
          capacity: String(project.workforce_capacity ?? ''),
          incidents: delay ? [incident] : [],
          shortages: [],
        },
  })
  const incidents = useFieldArray({ control, name: 'incidents' })
  const shortages = useFieldArray({ control, name: 'shortages' })
  const submit = handleSubmit((values) => {
    const daily_cost = Number(values.daily_cost)
    const mobilization_cost = Number(values.mobilization_cost)
    if (values.objective === 'cost' && !daily_cost && !mobilization_cost) {
      setError('root', { message: 'Indiquez des frais journaliers ou un coût de mobilisation.' })
      return
    }
    const more = values.alternatives.trim().split(/[, ]+/).filter(Boolean).map(Number)
    if (more.length > 4 || more.some((n) => !Number.isInteger(n) || n < 1 || n > 10000)) {
      setError('root', { message: 'Indiquez au plus quatre effectifs entiers entre 1 et 10 000.' })
      return
    }
    onRun(
      {
        objective: values.objective,
        deadline: values.deadline || null,
        capacity: Number(values.capacity) || null,
        daily_cost,
        mobilization_cost,
        incidents: values.incidents.map((i) => ({ ...i, material_id: i.material_id || null })),
        shortages: values.shortages,
        locked: tasks.filter((_, i) => values.tasks[i]?.locked).map((t) => t.id),
        delays: Object.fromEntries(
          tasks.flatMap((t, i) =>
            Number(values.tasks[i]?.delay) ? [[t.id, Number(values.tasks[i]?.delay)]] : [],
          ),
        ),
      },
      [...new Set([Number(values.capacity), ...more])],
    )
  })
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Objectif"
          options={Object.entries(objectives).map(([value, label]) => ({ value, label }))}
          {...register('objective')}
        />
        <Input
          label="Effectif maximal"
          type="number"
          min={1}
          max={10000}
          required
          {...register('capacity')}
        />
        <Input label="Fin impérative" type="date" {...register('deadline')} />
        <Input
          label="Frais par jour ouvré (Ar)"
          type="number"
          min={0}
          max={1e9}
          placeholder="0"
          {...register('daily_cost')}
        />
        <Input
          label="Mobilisation par personne au pic (Ar)"
          type="number"
          min={0}
          max={1e9}
          placeholder="0"
          {...register('mobilization_cost')}
        />
      </div>
      <p className="text-label-2 text-footnote">
        Les durées validées sont arrondies au jour ouvré supérieur. Le calendrier exclut les week-ends et les
        jours fériés connus. Les tâches terminées, validées ou bloquées restent figées.
      </p>
      <Input
        label="Autres effectifs à comparer (facultatif)"
        placeholder="8, 10, 12"
        {...register('alternatives')}
      />
      <section className="border-separator rounded-control border p-3">
        <h3 className="font-semibold">Retards et disponibilité des matériaux</h3>
        {incidents.fields.map((field, i) => (
          <div key={field.id} className="my-3 grid gap-3 sm:grid-cols-2">
            <Select
              label="Tâche concernée"
              required
              options={leaves.map((t) => ({ value: t.id, label: t.name }))}
              {...register(`incidents.${i}.task_id`)}
            />
            <Select
              label="Matériau indisponible"
              placeholder="Autre retard"
              options={project.materials.map((m) => ({ value: m.id, label: m.name }))}
              {...register(`incidents.${i}.material_id`)}
            />
            <Input
              required
              type="date"
              label="Reprise possible le"
              {...register(`incidents.${i}.available_on`)}
            />
            <Input required maxLength={300} label="Motif" {...register(`incidents.${i}.reason`)} />
            <Button variant="plain" onClick={() => incidents.remove(i)}>
              Retirer le retard
            </Button>
          </div>
        ))}
        <Button variant="plain" disabled={!leaves.length} onClick={() => incidents.append(incident)}>
          Ajouter un retard
        </Button>
      </section>
      <section className="border-separator rounded-control border p-3">
        <h3 className="font-semibold">Réduction temporaire de l’effectif</h3>
        {shortages.fields.map((field, i) => (
          <div key={field.id} className="my-3 grid items-end gap-3 sm:grid-cols-4">
            <Input
              required
              label="Ouvriers indisponibles"
              type="number"
              min={1}
              max={10000}
              {...register(`shortages.${i}.unavailable`, { valueAsNumber: true })}
            />
            <Input required label="Du" type="date" {...register(`shortages.${i}.start`)} />
            <Input required label="Au inclus" type="date" {...register(`shortages.${i}.end`)} />
            <Button variant="plain" onClick={() => shortages.remove(i)}>
              Retirer
            </Button>
          </div>
        ))}
        <Button
          variant="plain"
          onClick={() => shortages.append({ start: today(), end: today(), unavailable: 1 })}
        >
          Ajouter une réduction
        </Button>
      </section>
      <details className="border-separator rounded-control border p-3">
        <summary className="cursor-pointer font-semibold">Dates à verrouiller et délais techniques</summary>
        <p className="text-label-2 my-2">
          Le délai en jours ouvrés s’ajoute après la tâche avant de démarrer ses successeurs.
        </p>
        <div className="divide-separator max-h-64 divide-y overflow-auto">
          {tasks.map((t, i) => (
            <div key={t.id} className="grid grid-cols-[1fr_6rem] items-center gap-2 py-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  {...register(`tasks.${i}.locked`)}
                  disabled={
                    !t.start_date ||
                    !t.end_date ||
                    t.progress === 100 ||
                    !!t.validated_at ||
                    t.status === 'bloquee'
                  }
                />
                {t.name} · {formatDate(t.start_date)} – {formatDate(t.end_date)}
              </label>
              {tasks.some((other) => other.depends_on.includes(t.id)) && (
                <Input
                  type="number"
                  min={0}
                  max={365}
                  placeholder="0 j"
                  label={`Délai après ${t.name}`}
                  hideLabel
                  {...register(`tasks.${i}.delay`)}
                />
              )}
            </div>
          ))}
        </div>
      </details>
      {errors.root?.message && <Alert>{errors.root.message}</Alert>}
      <Button className="self-start" type="submit" loading={busy}>
        Simuler un scénario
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
  const rows = buildRows(proposed, []).map((r) => ({ ...r, isCritical: !!byId.get(r.task.id)?.critical }))
  const [focus, setFocus] = useState('')
  const metrics = [
    ['Fin', formatDate(before.finish), formatDate(after.finish)],
    ['Durée ouvrée', `${before.days} j`, `${after.days} j`],
    ['Coût renseigné', formatAr(before.cost), formatAr(after.cost)],
    ['Retard', `${before.late_days} j`, `${after.late_days} j`],
    ['Pic d’effectif restant', before.peak, after.peak],
  ]
  return (
    <div className="flex flex-col gap-4">
      <p className="font-semibold">
        {objectives[parameters.objective]} ·{' '}
        {optimal ? 'Optimum démontré' : 'Solution réalisable, optimum non démontré'}
        {scenario.applied_at && ' · Appliqué le ' + formatDateTime(scenario.applied_at)}
      </p>
      <p className="text-label-2 text-footnote">
        Plafond de {parameters.capacity ?? '—'} personnes · Fin impérative {formatDate(parameters.deadline)} ·
        Frais de {formatAr(parameters.daily_cost)} par jour et {formatAr(parameters.mobilization_cost)} par
        personne au pic, en plus des matériaux et affectations chiffrés.
      </p>
      <ul className="text-footnote text-label-2">
        {parameters.shortages.map((a, i) => (
          <li key={i}>
            {a.unavailable} ouvriers indisponibles du {formatDate(a.start)} au {formatDate(a.end)}
          </li>
        ))}
        {parameters.locked.map((id) => (
          <li key={id}>Dates verrouillées pour {byId.get(id)?.name}</li>
        ))}
        {Object.entries(parameters.delays).map(([id, n]) => (
          <li key={id}>
            Délai de {n} j après {byId.get(id)?.name}
          </li>
        ))}
      </ul>
      {(before.incomplete || after.incomplete) && (
        <Alert tone="warning">Certaines dates manquent. Les indicateurs correspondants sont partiels.</Alert>
      )}
      <dl className="bg-surface-2 grid grid-cols-2 gap-3 rounded-xl p-4 sm:grid-cols-5">
        {metrics.map(([label, a, b]) => (
          <div key={label}>
            <dt className="text-label-2 text-footnote">{label}</dt>
            <dd className="text-body tabular-nums">
              {a} → <strong>{b}</strong>
            </dd>
          </div>
        ))}
      </dl>
      {!!scenario.result.allocation?.length && (
        <details open className="border-separator rounded-control border p-3">
          <summary className="cursor-pointer font-semibold">Répartition des ouvriers</summary>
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
        </details>
      )}
      <h3 className="font-semibold">Gantt initial et proposé</h3>
      <p className="text-label-2 text-footnote">
        Le chemin critique en rouge tient compte des dépendances et délais techniques, hors capacités. Le
        retard est mesuré par rapport à la livraison de référence, à défaut à la fin impérative.
      </p>
      <GanttView
        project={proposed}
        initial={buildRows(original, [])}
        rows={rows}
        today={dayOf(today())}
        fromStart
        onAction={() => undefined}
        onOpen={(t) => setFocus(t.id)}
      />
      {focus && (
        <Alert tone="info">
          {byId.get(focus)?.name} · {byId.get(focus)?.reason}
        </Alert>
      )}
      <ul className="divide-separator max-h-64 divide-y overflow-auto">
        {changes.map((c) => (
          <li key={c.id} className="py-2">
            <strong>{c.name}</strong> · {formatDate(c.start)} – {formatDate(c.end)} →{' '}
            {formatDate(c.proposed_start)} – {formatDate(c.proposed_end)}
            <p className="text-footnote text-label-2">{c.reason}</p>
          </li>
        ))}
      </ul>
      {assumptions.length > 0 && <Alert tone="warning">{assumptions.join(' ')}</Alert>}
    </div>
  )
}

export function OptimizationDialog({
  project,
  onClose,
  delay,
}: {
  delay: boolean
  project: ProjectDetail
  onClose: () => void
}) {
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
  const [batch, setBatch] = useState<{ capacity: number; scenario?: Scenario; error?: string }[]>([])
  const [running, setRunning] = useState(false)
  async function compare(body: Options, capacities: number[]) {
    setRunning(true)
    setBatch([])
    let first = ''
    for (const capacity of capacities) {
      try {
        const saved = await run.mutateAsync({ ...body, capacity })
        first ||= saved.id
        setBatch((old) => [...old, { capacity, scenario: saved }])
      } catch (error) {
        setBatch((old) => [...old, { capacity, error: errorMessage(error) }])
      }
    }
    setSelected(first)
    setRunning(false)
  }
  const [source, setSource] = useState<Scenario>()
  const [selected, setSelected] = useState('')
  const [confirm, setConfirm] = useState(false)
  const { notify } = useToast()
  const scenario =
    history.data?.find((s) => s.id === selected) ?? (run.data?.id === selected ? run.data : undefined)
  const latest = history.data?.find((s) => s.applied_at)
  const title = project.can_manage ? 'Optimiser le planning' : 'Historique des scénarios'
  return (
    <>
      <Dialog
        open
        title={title}
        description="Une simulation enregistre une proposition. Seule la confirmation modifie les dates du chantier."
        size="xl"
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Fermer
            </Button>
            {project.can_manage && scenario && (
              <Button
                variant="secondary"
                onClick={() => {
                  setBatch([])
                  setSource(scenario)
                  setSelected('')
                  apply.reset()
                  run.reset()
                }}
              >
                Reprendre les paramètres
              </Button>
            )}
            {project.can_manage && scenario && !scenario.applied_at && (
              <Button onClick={() => setConfirm(true)}>Valider ce scénario</Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {history.isError && <ErrorState error={history.error} onRetry={() => void history.refetch()} />}
          <Select
            label="Historique des scénarios"
            disabled={running}
            value={selected}
            onChange={(e) => {
              setBatch([])
              setSelected(e.target.value)
              setSource(undefined)
              run.reset()
              apply.reset()
            }}
            placeholder={project.can_manage ? 'Nouvelle simulation' : 'Choisir un scénario'}
            options={(history.data ?? []).map((s, i, list) => ({
              value: s.id,
              label: `N° ${list.length - i} · ${formatDateTime(s.created_at)} · ${objectives[s.parameters.objective]} · ${s.applied_at ? 'Appliqué' : 'Simulé'}`,
            }))}
          />
          {batch.length > 0 && (
            <div className="divide-separator divide-y">
              {batch.map(({ capacity, scenario: s, error }) => (
                <div key={capacity} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <strong>{capacity} ouvriers</strong>
                  {s ? (
                    <>
                      <span>
                        {s.result.after.days} j · {formatDate(s.result.after.finish)} · retard{' '}
                        {s.result.after.late_days} j
                      </span>
                      <Button
                        disabled={running || selected === s.id}
                        size="sm"
                        variant="secondary"
                        onClick={() => setSelected(s.id)}
                      >
                        Comparer
                      </Button>
                    </>
                  ) : (
                    <Alert>{error}</Alert>
                  )}
                </div>
              ))}
            </div>
          )}
          {project.can_manage && !history.isPending && (
            <div hidden={!!scenario}>
              {source && (
                <p className="text-footnote text-label-2 mb-3">
                  Paramètres du {formatDateTime(source.created_at)} repris pour les tâches et ouvriers encore
                  présents. Vérifiez les contraintes avant de relancer.
                </p>
              )}
              <Configuration
                key={source?.id ?? latest?.id ?? 'new'}
                delay={delay && !source}
                initial={source?.parameters ?? latest?.parameters}
                project={project}
                busy={running}
                onRun={(body, capacities) => void compare(body, capacities)}
              />
            </div>
          )}

          {scenario && <Comparison key={scenario.id} project={project} scenario={scenario} />}
          {apply.isError && <Alert>{errorMessage(apply.error)}</Alert>}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirm}
        title="Appliquer les dates proposées ?"
        description="Les dates, la livraison prévisionnelle et l’effectif du scénario seront appliqués. Les dates initiales resteront consultables dans l’historique."
        confirmLabel="Appliquer les dates"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          try {
            await apply.mutateAsync(selected)
            await history.refetch()
            notify('Dates du scénario appliquées.')
            onClose()
          } catch {
            setConfirm(false)
          }
        }}
      />
    </>
  )
}
