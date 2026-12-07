import { MutationCache, QueryClient } from '@tanstack/react-query'

import { ApiError } from './api'

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    mutationCache: new MutationCache({
      // Conditions publiées pendant la session : la demande d'acceptation s'affiche aussitôt.
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'terms_acceptance_required')
          void client.invalidateQueries({ queryKey: ['me', 'legal', 'status'] })
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
          return count < 2
        },
      },
      mutations: { retry: false },
    },
  })
  return client
}
