import { Link } from 'react-router'
import { Input } from '@/components/ui/Input'
import { today, toLocalInput, formatDate } from '@/lib/format'
import { ProtectedImage } from './ProtectedImage'
import { SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { Timeline } from '@/components/ui/Timeline'
import { NoMatch, ToolbarSelect } from '@/components/ui/Toolbar'
import { useUrlParams } from '@/lib/useUrlParams'

import { useProjectHistory } from '../business/queries'
import type { ProjectEvent } from '../business/types'
import { useProjectContext } from './useProjectContext'

const KINDS: Record<ProjectEvent['kind'], string> = {
  projet: 'Projet',
  planning: 'Planning',
  avancement: 'Avancement',
  photo: 'Photographies',
  reception: 'Réception',
}

export function HistoryPage() {
  const project = useProjectContext()
  const query = useProjectHistory(project.id)
  const [params, update] = useUrlParams()
  const kind = params.get('type') ?? ''
  const day = params.get('jour') ?? ''
  const task = params.get('tache') ?? ''
  const change = (key: string, value: string) =>
    update((next) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const events = query.data.filter(
    (e) =>
      (kind === 'incident' ? e.incident : !kind || e.kind === kind) &&
      (!task || e.task_id === task) &&
      (!day || toLocalInput(e.created_at).slice(0, 10) === day),
  )
  const days = new Map<string, ProjectEvent[]>()
  for (const event of events) {
    const key = toLocalInput(event.created_at).slice(0, 10)
    const group = days.get(key) ?? []
    group.push(event)
    days.set(key, group)
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title3 font-semibold">Journal du chantier</h2>
        <Input
          type="date"
          label="Jour du chantier"
          value={day}
          max={today()}
          onChange={(e) => change('jour', e.target.value)}
        />
        <ToolbarSelect
          label="Tâche du journal"
          value={task}
          onChange={(value) => change('tache', value)}
          options={[
            { value: '', label: 'Toutes les tâches' },
            ...project.tasks.map((t) => ({ value: t.id, label: t.name })),
          ]}
        />
        <ToolbarSelect
          label="Type d’événement"
          value={kind}
          onChange={(value) => change('type', value)}
          options={[
            { value: '', label: 'Tous les événements' },
            { value: 'incident', label: 'Retards et blocages' },
            ...Object.entries(KINDS).map(([value, label]) => ({ value, label })),
          ]}
        />
      </div>
      <div className="text-accent flex gap-4">
        <Link to={'/projets/' + project.id + '/suivi'}>Suivi des travaux</Link>
        <Link to={'/projets/' + project.id + '/photos' + (task ? '?tache=' + task : '')}>
          {project.can_manage ? 'Ajouter ou consulter les photos' : 'Consulter les photos'}
        </Link>
      </div>
      {events.length ? (
        Array.from(days, ([date, entries]) => (
          <SettingsSection key={date} padded title={formatDate(date)}>
            <Timeline
              items={entries.map((e) => ({
                id: e.id,
                title: e.title,
                detail: e.detail,
                author: e.author_name,
                at: e.created_at,
              }))}
            />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {entries
                .flatMap((e) =>
                  (e.photo_ids ?? []).map((id) => (
                    <Link key={id} to={'/projets/' + project.id + '/photos?tache=' + (e.task_id ?? '')}>
                      <ProtectedImage projectId={project.id} photoId={id} alt={e.detail ?? e.title} />
                    </Link>
                  )),
                )
                .slice(0, day ? undefined : 4)}
            </div>
          </SettingsSection>
        ))
      ) : (
        <NoMatch
          onReset={() =>
            update((next) => {
              next.delete('type')
              next.delete('jour')
              next.delete('tache')
            })
          }
        />
      )}
    </div>
  )
}
