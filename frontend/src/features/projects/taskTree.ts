import type { Task } from '../business/types'

/** Ordonne les tâches d'une étape en arbre (parents puis sous-tâches), avec leur profondeur. */
export function taskTree(tasks: Task[], stageId: string): { task: Task; depth: number }[] {
  const inStage = tasks.filter((t) => t.stage_id === stageId)
  const children = new Map<string | null, Task[]>()
  for (const t of inStage) {
    const key = t.parent_id && inStage.some((p) => p.id === t.parent_id) ? t.parent_id : null
    children.set(key, [...(children.get(key) ?? []), t])
  }
  // Un regroupement commence avec sa première tâche élémentaire datée.
  const starts = new Map<string, number>()
  const firstStart = (task: Task): number => {
    const known = starts.get(task.id)
    if (known !== undefined) return known
    const nested = children.get(task.id)
    const start = nested?.length
      ? Math.min(...nested.map(firstStart))
      : task.start_date
        ? Date.parse(task.start_date)
        : Infinity
    starts.set(task.id, start)
    return start
  }
  const byStart = (a: Task, b: Task) => {
    const first = firstStart(a)
    const second = firstStart(b)
    return first === second ? a.position - b.position : first - second
  }
  const out: { task: Task; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const t of [...(children.get(parent) ?? [])].sort(byStart)) {
      out.push({ task: t, depth })
      walk(t.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}
