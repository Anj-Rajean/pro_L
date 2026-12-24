import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'

import { api, type RequestOptions } from '@/lib/api'

import type {
  CriticalPath,
  CostReference,
  DemandDetail,
  DemandSummary,
  EngineerChoice,
  Photo,
  PredictionModel,
  ProgressEntry,
  ProjectDetail,
  ProjectEvent,
  ProjectSummary,
  Quote,
  ReferenceProject,
  Service,
  Simulation,
} from './types'

export const keys = {
  simulations: ['simulations'] as const,
  simulation: (id: string) => ['simulations', id] as const,
  demands: (status: string) => ['demands', 'list', status] as const,
  demandsAll: ['demands'] as const,
  demandLists: ['demands', 'list'] as const,
  demand: (id: string) => ['demands', 'detail', id] as const,
  engineers: ['demands', 'engineers'] as const,
  quotes: ['quotes', 'list'] as const,
  quotesAll: ['quotes'] as const,
  quoteLists: ['quotes', 'list'] as const,
  quote: (id: string) => ['quotes', 'detail', id] as const,
  services: ['services'] as const,
  adminServices: ['admin', 'services'] as const,
  projects: ['projects', 'list'] as const,
  projectsAll: ['projects'] as const,
  project: (id: string) => ['projects', 'detail', id] as const,
  criticalPath: (id: string) => ['projects', 'critical-path', id] as const,
  projectHistory: (id: string) => ['projects', 'history', id] as const,
  photos: (id: string) => ['projects', 'photos', id] as const,
  history: (taskId: string) => ['tasks', 'history', taskId] as const,
  references: ['admin', 'estimation', 'references'] as const,
  referenceProjects: ['admin', 'estimation', 'reference-projects'] as const,
  models: ['admin', 'estimation', 'models'] as const,
}

export const useSimulations = (enabled = true) =>
  useQuery({ queryKey: keys.simulations, queryFn: () => api<Simulation[]>('/simulations'), enabled })

export const useSimulation = (id: string) =>
  useQuery({
    enabled: !!id,
    queryKey: keys.simulation(id),
    queryFn: () => api<Simulation>(`/simulations/${id}`),
  })

export const useDemands = (status: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: keys.demands(status),
    queryFn: () => api<DemandSummary[]>('/demands', { query: { status: status || undefined } }),
  })

export const useDemand = (id: string) =>
  useQuery({
    queryKey: keys.demand(id),
    queryFn: () => api<DemandDetail>(`/demands/${id}`),
    refetchInterval: 30000,
  })

export const useEngineers = (enabled: boolean) =>
  useQuery({
    queryKey: keys.engineers,
    queryFn: () => api<EngineerChoice[]>('/demands/engineers'),
    enabled,
  })

export const useQuotes = (enabled = true) =>
  useQuery({ queryKey: keys.quotes, queryFn: () => api<Quote[]>('/quotes'), enabled })

export const useQuote = (id: string) =>
  useQuery({ queryKey: keys.quote(id), queryFn: () => api<Quote>(`/quotes/${id}`) })

export const useServices = (enabled = true) =>
  useQuery({
    queryKey: keys.services,
    queryFn: () => api<Service[]>('/services'),
    enabled,
    staleTime: 60_000,
  })

export const useAdminServices = () =>
  useQuery({ queryKey: keys.adminServices, queryFn: () => api<Service[]>('/admin/services') })

export const useProjects = (enabled = true) =>
  useQuery({ queryKey: keys.projects, queryFn: () => api<ProjectSummary[]>('/projects'), enabled })

export const useProject = (id: string | null) =>
  useQuery({
    queryKey: keys.project(id ?? ''),
    queryFn: () => api<ProjectDetail>(`/projects/${id ?? ''}`),
    enabled: id !== null,
  })

export const useProjectHistory = (id: string) =>
  useQuery({
    queryKey: keys.projectHistory(id),
    queryFn: () => api<ProjectEvent[]>(`/projects/${id}/history`),
  })

export const useCriticalPath = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.criticalPath(id),
    queryFn: () => api<CriticalPath>(`/projects/${id}/critical-path`),
    enabled,
  })

export const usePhotos = (id: string) =>
  useQuery({ queryKey: keys.photos(id), queryFn: () => api<Photo[]>(`/projects/${id}/photos`) })

export const useTaskHistory = (taskId: string | null) =>
  useQuery({
    queryKey: keys.history(taskId ?? ''),
    queryFn: () => api<ProgressEntry[]>(`/tasks/${taskId ?? ''}/history`),
    enabled: taskId !== null,
  })

export const useReferences = () =>
  useQuery({ queryKey: keys.references, queryFn: () => api<CostReference[]>('/admin/estimation/references') })

export const useReferenceProjects = () =>
  useQuery({
    queryKey: keys.referenceProjects,
    queryFn: () => api<ReferenceProject[]>('/admin/estimation/reference-projects'),
  })

export const useModels = () =>
  useQuery({ queryKey: keys.models, queryFn: () => api<PredictionModel[]>('/admin/estimation/models') })

/**
 * Mutation générique : appelle l'API puis invalide les requêtes indiquées.
 * Le résultat du détail renvoyé par l'API est placé directement en cache quand `setData` est fourni.
 */
export function useApiMutation<T, V = undefined>(
  request: (variables: V) => { path: string } & RequestOptions,
  options: { invalidate?: QueryKey[]; setData?: (data: T) => QueryKey | null } = {},
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (variables: V) => {
      const { path, ...rest } = request(variables)
      return api<T>(path, rest)
    },
    onSuccess: async (data) => {
      const key = options.setData?.(data)
      if (key) queryClient.setQueryData(key, data)
      await Promise.all((options.invalidate ?? []).map((k) => queryClient.invalidateQueries({ queryKey: k })))
    },
  })
}
