import type { RequestOptions } from '@/lib/api'

import { keys, useApiMutation } from '../business/queries'
import type { ProjectDetail } from '../business/types'

/** Toute action sur un projet renvoie le détail à jour, placé directement en cache. */
export function useProjectAction<V>(projectId: string, request: (v: V) => { path: string } & RequestOptions) {
  return useApiMutation<ProjectDetail, V>(request, {
    setData: () => keys.project(projectId),
    invalidate: [
      keys.projects,
      keys.criticalPath(projectId),
      keys.projectHistory(projectId),
      ['projects', 'progress', projectId],
      ['tasks', 'history'],
    ],
  })
}
