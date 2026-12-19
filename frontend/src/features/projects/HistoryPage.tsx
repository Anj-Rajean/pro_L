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
  const change = (value: string) =>
    update((next) => {
      if (value) next.set('type', value)
      else next.delete('type')
    })
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const events = query.data.filter((e) => !kind || e.kind === kind)
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title3 font-semibold">Journal du chantier</h2>
        <ToolbarSelect
          label="Type d’événement"
          value={kind}
          onChange={change}
          options={[
            { value: '', label: 'Tous les événements' },
            ...Object.entries(KINDS).map(([value, label]) => ({ value, label })),
          ]}
        />
      </div>
      {events.length ? (
        <SettingsSection padded title="Historique du projet">
          <Timeline
            items={events.map((e) => ({
              id: e.id,
              title: e.title,
              detail: e.detail,
              author: e.author_name,
              at: e.created_at,
            }))}
          />
        </SettingsSection>
      ) : (
        <NoMatch onReset={() => change('')} />
      )}
    </div>
  )
}
