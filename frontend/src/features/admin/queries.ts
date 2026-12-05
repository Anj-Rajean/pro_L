import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { Permission, Role } from '@/lib/types'

export const adminKeys = {
  users: (params: object) => ['admin', 'users', params] as const,
  usersAll: ['admin', 'users'] as const,
  user: (id: string) => ['admin', 'user', id] as const,
  invitations: (params: object) => ['admin', 'invitations', params] as const,
  invitationsAll: ['admin', 'invitations'] as const,
  roles: ['admin', 'roles'] as const,
  permissions: ['admin', 'permissions'] as const,
  audit: (params: object) => ['admin', 'audit', params] as const,
  stats: ['admin', 'stats'] as const,
  policy: ['admin', 'policy'] as const,
}

export function useRoles() {
  return useQuery({ queryKey: adminKeys.roles, queryFn: () => api<Role[]>('/admin/roles') })
}

export function usePermissions() {
  return useQuery({
    queryKey: adminKeys.permissions,
    queryFn: () => api<Permission[]>('/admin/permissions'),
    staleTime: Infinity,
  })
}
