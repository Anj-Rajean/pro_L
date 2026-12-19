import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { ProjectEstimate } from './ProjectEstimates'

export const estimateKey = (id: string) => ['project-estimates', id]
export const useEstimates = (id: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: estimateKey(id),
    queryFn: () => api<ProjectEstimate[]>(`/projects/${id}/estimates`),
  })
