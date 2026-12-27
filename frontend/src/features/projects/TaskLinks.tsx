import { Checkbox } from '@/components/ui/Checkbox'
import { formatDate } from '@/lib/format'
import type { Task } from '../business/types'
import { dayOf, isoOf, stepDay } from '../planning/model'

function ancestors(tasks: Task[], parent: string | null) {
  const ids = new Set<string>()
  while (parent && !ids.has(parent)) {
    ids.add(parent)
    parent = tasks.find((t) => t.id === parent)?.parent_id ?? null
  }
  return ids
}

/** Premier jour possible après les préalables. Le serveur écarte ensuite les jours fériés. */
export function earliestStart(
  tasks: Task[],
  selected: Set<string>,
  parent: string | null,
  milestone: boolean,
) {
  const inherited = ancestors(tasks, parent)
  const prerequisites = new Set(selected)
  for (const t of tasks) if (inherited.has(t.id)) for (const id of t.depends_on) prerequisites.add(id)
  return tasks
    .flatMap((t) => {
      const parents = ancestors(tasks, t.parent_id)
      const before = prerequisites.has(t.id) || [...prerequisites].some((id) => parents.has(id))
      if (!before || t.has_children || t.archive_reason || !t.end_date) return []
      // Un jalon partage le dernier jour ; une durée fractionnaire en libère la fin.
      const shared = milestone || t.duration_days === 0 || (t.duration_days ?? 0) % 1 !== 0
      return [shared ? t.end_date : isoOf(stepDay(dayOf(t.end_date), 1))]
    })
    .sort()
    .at(-1)
}

export function TaskLinks({
  tasks,
  task,
  parent,
  selected,
  onChange,
}: {
  tasks: Task[]
  task: Task | null
  parent: string | null
  selected: Set<string>
  onChange: (next: Set<string>) => void
}) {
  const parents = ancestors(tasks, parent)
  const options = tasks.filter(
    (t) =>
      !t.archive_reason &&
      t.id !== task?.id &&
      !parents.has(t.id) &&
      (!task || !ancestors(tasks, t.parent_id).has(task.id)),
  )
  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className="sr-only">Tâches préalables</legend>
      <p className="text-footnote text-label-2">
        {task?.actual_start_date
          ? 'Seuls les travaux terminés au plus tard au début réel peuvent être ajoutés.'
          : 'Sans préalable, les travaux peuvent se dérouler en parallèle. Sinon, les travaux commencent le jour ouvré suivant la dernière fin prévue.'}
      </p>
      {options.length ? (
        <div className="grid max-h-60 gap-3 overflow-y-auto">
          {options.map((t) => (
            <Checkbox
              key={t.id}
              label={t.name}
              aria-label={t.name}
              description={t.end_date ? 'Fin prévue le ' + formatDate(t.end_date) : 'Fin à planifier'}
              checked={selected.has(t.id)}
              disabled={
                !selected.has(t.id) &&
                !!task?.actual_start_date &&
                (!t.actual_end_date || t.actual_end_date > task.actual_start_date)
              }
              onChange={(e) => {
                const next = new Set(selected)
                if (e.target.checked) next.add(t.id)
                else next.delete(t.id)
                onChange(next)
              }}
            />
          ))}
        </div>
      ) : (
        <p className="text-footnote">Aucune autre tâche dans ce projet.</p>
      )}
    </fieldset>
  )
}
