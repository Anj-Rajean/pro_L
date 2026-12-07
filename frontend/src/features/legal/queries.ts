import { useQuery } from '@tanstack/react-query'

import { api, ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Page } from '@/lib/types'

import type {
  Acceptance,
  AdminDocument,
  AdminVersionDetail,
  LegalStatistics,
  LegalStatus,
  LegalVersion,
  PrivacyPreference,
  VersionAcceptance,
  VersionSummary,
} from './types'

export const legalKeys = {
  status: ['me', 'legal', 'status'] as const,
  acceptances: ['me', 'legal', 'acceptances'] as const,
  preferences: ['me', 'privacy', 'preferences'] as const,
  all: ['legal'] as const,
  document: (code: string, version?: string) => ['legal', code, version ?? 'current'] as const,
  versions: (code: string) => ['legal', code, 'versions'] as const,
  admin: ['admin', 'legal'] as const,
  adminDocuments: ['admin', 'legal', 'documents'] as const,
  adminVersion: (id: string) => ['admin', 'legal', 'version', id] as const,
}

/** Document public ; `null` s'il n'est pas (encore) publié. */
export function useLegalDocument(code: string, version?: string) {
  return useQuery({
    queryKey: legalKeys.document(code, version),
    queryFn: async () => {
      try {
        const path = version ? `versions/${encodeURIComponent(version)}` : 'current'
        return await api<LegalVersion>(`/legal/documents/${encodeURIComponent(code)}/${path}`, {
          auth: false,
        })
      } catch (error) {
        if (error instanceof ApiError && [404, 422].includes(error.status)) return null
        throw error
      }
    },
    // La version lue puis cochée à l'inscription ne doit pas changer à l'insu de l'utilisateur.
    refetchOnReconnect: false,
  })
}

export function useLegalVersions(code: string, enabled: boolean) {
  return useQuery({
    queryKey: legalKeys.versions(code),
    queryFn: () =>
      api<VersionSummary[]>(`/legal/documents/${encodeURIComponent(code)}/versions`, { auth: false }),
    enabled,
  })
}

export function useLegalStatus() {
  const { status } = useAuth()
  return useQuery({
    queryKey: legalKeys.status,
    queryFn: () => api<LegalStatus>('/users/me/legal/status'),
    enabled: status === 'authenticated',
    // Une version programmée peut entrer en vigueur pendant que l'application est ouverte.
    refetchInterval: 10 * 60_000,
  })
}

export function useAcceptances() {
  return useQuery({
    queryKey: legalKeys.acceptances,
    queryFn: () => api<Acceptance[]>('/users/me/legal/acceptances'),
  })
}

export function usePrivacyPreferences() {
  return useQuery({
    queryKey: legalKeys.preferences,
    queryFn: () => api<PrivacyPreference[]>('/users/me/privacy/preferences'),
  })
}

export function useAdminDocuments() {
  return useQuery({
    queryKey: legalKeys.adminDocuments,
    queryFn: () => api<AdminDocument[]>('/admin/legal/documents'),
  })
}

export function useAdminVersion(id: string) {
  return useQuery({
    queryKey: legalKeys.adminVersion(id),
    queryFn: () => api<AdminVersionDetail>(`/admin/legal/versions/${id}`),
  })
}

export function useLegalStatistics(enabled: boolean) {
  return useQuery({
    queryKey: [...legalKeys.admin, 'statistics'],
    queryFn: () => api<LegalStatistics[]>('/admin/legal/statistics'),
    enabled,
  })
}

export function useVersionAcceptances(id: string, page: number, enabled: boolean) {
  return useQuery({
    queryKey: [...legalKeys.admin, 'acceptances', id, page],
    queryFn: () =>
      api<Page<VersionAcceptance>>(`/admin/legal/versions/${id}/acceptances`, {
        query: { page, page_size: 20 },
      }),
    enabled,
  })
}
