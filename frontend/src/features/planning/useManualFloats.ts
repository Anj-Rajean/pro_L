import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/lib/auth'

type Floats = Record<string, number>

function readFloats(key: string): Floats {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? '{}')
    if (saved && typeof saved === 'object') {
      return Object.fromEntries(
        Object.entries(saved).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0),
      )
    }
  } catch {
    // Le navigateur peut interdire le stockage.
  }
  return {}
}

/** Repères personnels du tableau, indépendants du chemin critique partagé. */
export function useManualFloats(projectId: string) {
  const { user } = useAuth()
  const client = useQueryClient()
  const key = `iolty.marges.${user?.id ?? ''}.${projectId}`
  const queryKey = [key]
  const { data: floats } = useQuery({
    queryKey,
    queryFn: () => readFloats(key),
    initialData: () => readFloats(key),
    staleTime: Infinity,
  })
  const saveFloat = (id: string, value: number | null) => {
    const current = readFloats(key)
    const next =
      value === null
        ? Object.fromEntries(Object.entries(current).filter(([taskId]) => taskId !== id))
        : { ...current, [id]: value }
    try {
      window.localStorage.setItem(key, JSON.stringify(next))
      client.setQueryData(queryKey, next)
      return true
    } catch {
      return false
    }
  }
  return { floats, saveFloat }
}
