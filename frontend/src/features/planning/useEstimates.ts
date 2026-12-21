import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/lib/auth'
import type { ProjectDetail } from '../business/types'
import { api } from '@/lib/api'
import type { ProjectEstimate } from './ProjectEstimates'

export function useEstimateAccess(project?: ProjectDetail) {
  const { user, can } = useAuth()
  const responsible = !!project && project.engineer.id === user?.id
  return {
    readable: responsible || can('projects.read_all'),
    writable: responsible && project.can_manage && can('tasks.create'),
  }
}

export const estimateKey = (id: string) => ['project-estimates', id]
export const useEstimates = (id: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: estimateKey(id),
    queryFn: () => api<ProjectEstimate[]>(`/projects/${id}/estimates`),
  })
