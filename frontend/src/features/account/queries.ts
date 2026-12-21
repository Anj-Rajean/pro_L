import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { LoginHistoryEntry, MfaStatus, NotificationPreferences, Profile, SessionInfo } from '@/lib/types'

export const accountKeys = {
  profile: ['me'] as const,
  sessions: ['me', 'sessions'] as const,
  history: ['me', 'login-history'] as const,
  mfa: ['me', 'mfa'] as const,
  notifications: ['me', 'notifications'] as const,
}

export function useProfile() {
  const query = useQuery({ queryKey: accountKeys.profile, queryFn: () => api<Profile>('/users/me') })
  const { updateUser } = useAuth()
  useEffect(() => {
    if (query.data?.permissions) updateUser({ permissions: query.data.permissions })
  }, [query.data?.permissions, updateUser])
  return query
}

/** Met à jour le profil en cache et la session affichée (nom, photo). */
export function useApplyProfile() {
  const queryClient = useQueryClient()
  const { updateUser } = useAuth()
  return (profile: Profile) => {
    queryClient.setQueryData(accountKeys.profile, profile)
    updateUser({
      first_name: profile.first_name,
      last_name: profile.last_name,
      avatar_url: profile.avatar_url,
      email: profile.email,
    })
  }
}

export function useUpdateProfile() {
  const apply = useApplyProfile()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Profile>('/users/me', { method: 'PATCH', body }),
    onSuccess: apply,
  })
}

export function useSessions() {
  return useQuery({ queryKey: accountKeys.sessions, queryFn: () => api<SessionInfo[]>('/users/me/sessions') })
}

export function useLoginHistory() {
  return useQuery({
    queryKey: accountKeys.history,
    queryFn: () => api<LoginHistoryEntry[]>('/users/me/login-history', { query: { limit: 20 } }),
  })
}

export function useMfaStatus() {
  return useQuery({ queryKey: accountKeys.mfa, queryFn: () => api<MfaStatus>('/auth/mfa/status') })
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: accountKeys.notifications,
    queryFn: () => api<NotificationPreferences>('/users/me/notification-preferences'),
  })
}
