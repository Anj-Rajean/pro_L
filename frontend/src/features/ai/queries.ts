import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { AiCatalog } from './types'

export const useAiCatalog = () =>
  useQuery({
    queryKey: ['ai', 'catalog'],
    queryFn: () => api<AiCatalog>('/ai/catalog', { auth: false }),
    staleTime: Infinity,
  })
