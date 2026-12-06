import type { Task } from '../business/types'

/** Ordonne les tâches d'une étape en arbre (parents puis sous-tâches), avec leur profondeur. */
export function taskTree(tasks: Task[], stageId: string): { task: Task; depth: number }[] {
  const inStage = tasks.filter((t) => t.stage_id === stageId)
  const children = new Map<string | null, Task[]>()
  for (const t of inStage) {
    const key = t.parent_id && inStage.some((p) => p.id === t.parent_id) ? t.parent_id : null
    children.set(key, [...(children.get(key) ?? []), t])
  }
  const out: { task: Task; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const t of [...(children.get(parent) ?? [])].sort((a, b) => a.position - b.position)) {
      out.push({ task: t, depth })
      walk(t.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}
